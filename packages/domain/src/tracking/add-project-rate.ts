import {
  and,
  asc,
  eq,
  inWorkspace,
  isNull,
  projectRates,
  projects,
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
import { giveEntriesTheRate } from "./time-entry";

export interface NewProjectRate {
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export async function addProjectRate(database: Database, actor: Actor, projectId: string, input: NewProjectRate) {
  const startsOn = input.startsOn ?? todayInUtc();
  rejectInvalid<keyof NewProjectRate>({
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: startsOnProblem(startsOn),
  });
  if (!isUuid(projectId)) throw new ProjectNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await lockProject(transaction, actor.workspaceId, projectId);
    const replaced = await rateStartingOn(transaction, actor.workspaceId, projectId, startsOn);
    const rate = hourlyRateColumns(input.hourlyRate);
    await transaction
      .insert(projectRates)
      .values({ workspaceId: actor.workspaceId, projectId, startsOn, ...rate })
      .onConflictDoUpdate({
        target: [projectRates.workspaceId, projectRates.projectId, projectRates.startsOn],
        set: rate,
      });
    const covered = await uninvoicedEntriesCoveredBy(transaction, actor.workspaceId, projectId, startsOn);
    const entriesWithNewRate = await giveEntriesTheRate(transaction, actor, covered, input.hourlyRate);
    await recordAudit(transaction, actor, {
      action: "project.rate_added",
      subjectId: projectId,
      before: replaced ?? null,
      after: { startsOn, hourlyRate: input.hourlyRate, entriesWithNewRate },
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

async function rateStartingOn(transaction: Transaction, workspaceId: string, projectId: string, startsOn: string) {
  const [rate] = await transaction
    .select({ amount: projectRates.hourlyRateAmount, currency: projectRates.hourlyRateCurrency })
    .from(projectRates)
    .where(
      and(
        eq(projectRates.workspaceId, workspaceId),
        eq(projectRates.projectId, projectId),
        eq(projectRates.startsOn, startsOn),
      ),
    );
  return rate && { startsOn, hourlyRate: rate };
}

async function uninvoicedEntriesCoveredBy(
  transaction: Transaction,
  workspaceId: string,
  projectId: string,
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
        isNull(timeEntries.invoiceLineId),
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
  return uninvoiced.filter((entry) => {
    const rate = rateOfEntry(rates, entry);
    return rate.taskId === null && rate.startsOn === startsOn;
  });
}
