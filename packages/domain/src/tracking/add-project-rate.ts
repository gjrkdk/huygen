import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  inWorkspace,
  isNull,
  lt,
  projectRates,
  projects,
  sql,
  timeEntries,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";
import { ProjectNotFound } from "./project-not-found";
import { todayInUtc } from "./project-rate";
import { auditValuesOf } from "./time-entry";

export interface NewProjectRate {
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export async function addProjectRate(database: Database, actor: Actor, projectId: string, input: NewProjectRate) {
  const startsOn = input.startsOn ?? todayInUtc();
  rejectInvalid<keyof NewProjectRate>({
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: isCalendarDate(startsOn) ? undefined : "A rate needs a start date, such as 2026-12-04.",
  });
  if (!isUuid(projectId)) throw new ProjectNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await lockProject(transaction, actor.workspaceId, projectId);
    const replaced = await rateStartingOn(transaction, actor.workspaceId, projectId, startsOn);
    const rate = { hourlyRateAmount: input.hourlyRate.amount, hourlyRateCurrency: input.hourlyRate.currency };
    await transaction
      .insert(projectRates)
      .values({ workspaceId: actor.workspaceId, projectId, startsOn, ...rate })
      .onConflictDoUpdate({
        target: [projectRates.workspaceId, projectRates.projectId, projectRates.startsOn],
        set: rate,
      });
    const entriesWithNewRate = await giveEntriesTheRate(transaction, actor, projectId, startsOn, input.hourlyRate);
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
    .where(rateOf(workspaceId, projectId, eq(projectRates.startsOn, startsOn)));
  return rate && { startsOn, hourlyRate: rate };
}

function rateOf(workspaceId: string, projectId: string, condition: ReturnType<typeof eq>) {
  return and(eq(projectRates.workspaceId, workspaceId), eq(projectRates.projectId, projectId), condition);
}

async function giveEntriesTheRate(
  transaction: Transaction,
  actor: Actor,
  projectId: string,
  startsOn: string,
  rate: Money,
) {
  const { workspaceId } = actor;
  const [nextRate] = await transaction
    .select({ startsOn: projectRates.startsOn })
    .from(projectRates)
    .where(rateOf(workspaceId, projectId, gt(projectRates.startsOn, startsOn)))
    .orderBy(asc(projectRates.startsOn))
    .limit(1);
  const entries = await transaction
    .select()
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.projectId, projectId),
        isNull(timeEntries.invoiceLineId),
        gte(timeEntries.date, startsOn),
        nextRate ? lt(timeEntries.date, nextRate.startsOn) : undefined,
        sql`(${timeEntries.hourlyRateAmount}, ${timeEntries.hourlyRateCurrency}) is distinct from (${rate.amount}, ${rate.currency})`,
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
  if (entries.length === 0) return [];
  const changed = await transaction
    .update(timeEntries)
    .set({ hourlyRateAmount: rate.amount, hourlyRateCurrency: rate.currency })
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.id, entries.map((entry) => entry.id))))
    .returning();
  for (const before of entries) {
    await recordAudit(transaction, actor, {
      action: "time_entry.changed",
      subjectId: before.id,
      before: auditValuesOf(before),
      after: auditValuesOf(changed.find((after) => after.id === before.id)!),
    });
  }
  return entries.map(({ id, date, hourlyRateAmount, hourlyRateCurrency }) => ({
    id,
    date,
    previousHourlyRate: { amount: hourlyRateAmount, currency: hourlyRateCurrency },
  }));
}
