import {
  and,
  asc,
  eq,
  inWorkspace,
  isNull,
  projects,
  projectTasks,
  taskRates,
  timeEntries,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { hourlyRateColumns, hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";
import { ProjectNotFound } from "./project-not-found";
import { rateOfEntry, selectProjectRates, startsOnProblem, todayInUtc } from "./project-rate";
import { TaskNotFound } from "./task-not-found";
import { giveEntriesTheRate } from "./time-entry";

export interface NewTaskRate {
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export async function addTaskRate(
  database: Database,
  actor: Actor,
  projectId: string,
  taskId: string,
  input: NewTaskRate,
) {
  const startsOn = input.startsOn ?? todayInUtc();
  rejectInvalid<keyof NewTaskRate>({
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: startsOnProblem(startsOn),
  });
  if (!isUuid(projectId)) throw new ProjectNotFound();
  if (!isUuid(taskId)) throw new TaskNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await lockProject(transaction, actor.workspaceId, projectId);
    await rejectTaskNotOnProject(transaction, actor.workspaceId, projectId, taskId);
    const replaced = await rateStartingOn(transaction, actor.workspaceId, projectId, taskId, startsOn);
    const rate = hourlyRateColumns(input.hourlyRate);
    await transaction
      .insert(taskRates)
      .values({ workspaceId: actor.workspaceId, projectId, taskId, startsOn, ...rate })
      .onConflictDoUpdate({
        target: [taskRates.workspaceId, taskRates.projectId, taskRates.taskId, taskRates.startsOn],
        set: rate,
      });
    const covered = await uninvoicedEntriesCoveredBy(transaction, actor.workspaceId, projectId, taskId, startsOn);
    const entriesWithNewRate = await giveEntriesTheRate(transaction, actor, covered, input.hourlyRate);
    await recordAudit(transaction, actor, {
      action: "project.task_rate_added",
      subjectId: projectId,
      before: replaced ?? null,
      after: { taskId, startsOn, hourlyRate: input.hourlyRate, entriesWithNewRate },
    });
    const [changed] = await selectProjects(transaction, actor.workspaceId, projectId);
    return changed!;
  });
}

async function lockProject(transaction: Transaction, workspaceId: string, projectId: string) {
  const [project] = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .for("update");
  if (!project) throw new ProjectNotFound();
}

async function rejectTaskNotOnProject(transaction: Transaction, workspaceId: string, projectId: string, taskId: string) {
  const [available] = await transaction
    .select({ taskId: projectTasks.taskId })
    .from(projectTasks)
    .where(
      and(
        eq(projectTasks.workspaceId, workspaceId),
        eq(projectTasks.projectId, projectId),
        eq(projectTasks.taskId, taskId),
      ),
    );
  if (!available) throw new TaskNotFound();
}

async function rateStartingOn(
  transaction: Transaction,
  workspaceId: string,
  projectId: string,
  taskId: string,
  startsOn: string,
) {
  const [rate] = await transaction
    .select({ amount: taskRates.hourlyRateAmount, currency: taskRates.hourlyRateCurrency })
    .from(taskRates)
    .where(
      and(
        eq(taskRates.workspaceId, workspaceId),
        eq(taskRates.projectId, projectId),
        eq(taskRates.taskId, taskId),
        eq(taskRates.startsOn, startsOn),
      ),
    );
  return rate && { taskId, startsOn, hourlyRate: rate };
}

async function uninvoicedEntriesCoveredBy(
  transaction: Transaction,
  workspaceId: string,
  projectId: string,
  taskId: string,
  startsOn: string,
) {
  const rates = await selectProjectRates(transaction, workspaceId, projectId);
  const uninvoiced = await transaction
    .select()
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.projectId, projectId),
        eq(timeEntries.taskId, taskId),
        isNull(timeEntries.invoiceLineId),
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
  return uninvoiced.filter((entry) => {
    const rate = rateOfEntry(rates, entry);
    return rate.taskId === taskId && rate.startsOn === startsOn;
  });
}
