import {
  and,
  eq,
  inWorkspace,
  projectMemberRates,
  projects,
  timeEntries,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { lockMember } from "./add-member-rate";
import { clientCurrencyProblem, hourlyRateColumns, hourlyRateProblem, isUuid, moneyOf, selectProjects, type Money } from "./project";
import { ProjectNotFound } from "./project-not-found";
import { lockProjectForNewRate, rateOfEntry, selectRatesOfProject, startsOnProblem } from "./project-rate";
import { giveEntriesTheRate, lockedUninvoicedEntries } from "./time-entry";

export interface NewProjectMemberRate {
  hourlyRate: Money;
  startsOn?: string | undefined;
}

const notBillingByPerson = "A rate per person is set on a project billing by person.";

export async function addProjectMemberRate(
  database: Database,
  actor: Actor,
  projectId: string,
  userId: string,
  input: NewProjectMemberRate,
) {
  refuseUnlessAdmin(actor, "projects");
  const startsOn = input.startsOn ?? todayInUtc();
  rejectInvalid<keyof NewProjectMemberRate>({
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: startsOnProblem(startsOn),
  });
  if (!isUuid(projectId)) throw new ProjectNotFound();
  const { workspaceId } = actor;

  return inWorkspace(database, workspaceId, async (transaction) => {
    await lockMember(transaction, workspaceId, userId);
    const clientCurrency = await lockProjectForNewRate(transaction, workspaceId, projectId);
    rejectInvalid({ billingMode: (await billsByPerson(transaction, workspaceId, projectId)) ? undefined : notBillingByPerson });
    rejectInvalid({ hourlyRate: clientCurrencyProblem(input.hourlyRate, clientCurrency) });
    const replaced = await rateStartingOn(transaction, workspaceId, projectId, userId, startsOn);
    const rate = hourlyRateColumns(input.hourlyRate);
    await transaction
      .insert(projectMemberRates)
      .values({ workspaceId, projectId, userId, startsOn, ...rate })
      .onConflictDoUpdate({
        target: [projectMemberRates.workspaceId, projectMemberRates.projectId, projectMemberRates.userId, projectMemberRates.startsOn],
        set: rate,
      });
    const covered = await uninvoicedEntriesCoveredBy(transaction, workspaceId, projectId, userId, startsOn);
    const entriesWithNewRate = await giveEntriesTheRate(transaction, actor, covered, input.hourlyRate);
    await recordAudit(transaction, actor, {
      action: "project.member_rate_added",
      subjectId: projectId,
      before: replaced ?? null,
      after: { userId, startsOn, hourlyRate: input.hourlyRate, entriesWithNewRate },
    });
    const [changed] = await selectProjects(transaction, workspaceId, projectId);
    return changed!;
  });
}

async function billsByPerson(transaction: Transaction, workspaceId: string, projectId: string) {
  const [project] = await transaction
    .select({ billingMode: projects.billingMode })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)));
  return project!.billingMode === "person";
}

async function rateStartingOn(transaction: Transaction, workspaceId: string, projectId: string, userId: string, startsOn: string) {
  const [rate] = await transaction
    .select({ amount: projectMemberRates.hourlyRateAmount, currency: projectMemberRates.hourlyRateCurrency })
    .from(projectMemberRates)
    .where(
      and(
        eq(projectMemberRates.workspaceId, workspaceId),
        eq(projectMemberRates.projectId, projectId),
        eq(projectMemberRates.userId, userId),
        eq(projectMemberRates.startsOn, startsOn),
      ),
    );
  return rate && { userId, startsOn, hourlyRate: moneyOf(rate.amount, rate.currency) };
}

async function uninvoicedEntriesCoveredBy(
  transaction: Transaction,
  workspaceId: string,
  projectId: string,
  userId: string,
  startsOn: string,
) {
  const rates = await selectRatesOfProject(transaction, workspaceId, projectId);
  const uninvoiced = await lockedUninvoicedEntries(
    transaction,
    workspaceId,
    and(eq(timeEntries.projectId, projectId), eq(timeEntries.userId, userId)),
  );
  return uninvoiced.filter((entry) => {
    const rate = rateOfEntry(rates, entry);
    return rate.by === "person_on_project" && rate.startsOn === startsOn;
  });
}
