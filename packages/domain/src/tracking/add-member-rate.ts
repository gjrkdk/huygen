import {
  and,
  asc,
  eq,
  inArray,
  inWorkspace,
  memberRates,
  members,
  projects,
  timeEntries,
  workspaces,
  type Database,
  type Transaction,
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { hourlyRateColumns, hourlyRateProblem, moneyOf, type Money } from "./project";
import { rateOfEntry, selectRates, startsOnProblem } from "./project-rate";
import { memberRatesOf } from "./member-rate";
import { giveEntriesTheRate, notInvoiced } from "./time-entry";

export interface NewMemberRate {
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export class MemberNotFound extends Error {
  constructor() {
    super("The workspace has no such member.");
  }
}

export async function addMemberRate(database: Database, actor: Actor, userId: string, input: NewMemberRate) {
  refuseUnlessAdmin(actor, "team");
  const startsOn = input.startsOn ?? todayInUtc();
  rejectInvalid<keyof NewMemberRate>({
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: startsOnProblem(startsOn),
  });
  const { workspaceId } = actor;

  return inWorkspace(database, workspaceId, async (transaction) => {
    await lockMember(transaction, workspaceId, userId);
    rejectInvalid({ hourlyRate: defaultCurrencyProblem(input.hourlyRate, await defaultCurrencyOf(transaction, workspaceId)) });
    const projectIds = await lockProjectsBillingByPerson(transaction, workspaceId);
    const replaced = await rateStartingOn(transaction, workspaceId, userId, startsOn);
    const rate = hourlyRateColumns(input.hourlyRate);
    const [added] = await transaction
      .insert(memberRates)
      .values({ workspaceId, userId, startsOn, ...rate })
      .onConflictDoUpdate({ target: [memberRates.workspaceId, memberRates.userId, memberRates.startsOn], set: rate })
      .returning({ id: memberRates.id });
    const entriesWithNewRate = await giveCoveredEntriesTheRate(transaction, actor, projectIds, userId, startsOn);
    await recordAudit(transaction, actor, {
      action: "workspace.member_rate_added",
      subjectId: added!.id,
      before: replaced ?? null,
      after: { userId, startsOn, hourlyRate: input.hourlyRate, entriesWithNewRate },
    });
    return { userId, ...(await memberRatesOf(transaction, workspaceId, [userId])).get(userId)! };
  });
}

function defaultCurrencyProblem(rate: Money, defaultCurrency: string) {
  return rate.currency === defaultCurrency
    ? undefined
    : `A default rate is in the workspace's default currency, ${defaultCurrency}.`;
}

async function defaultCurrencyOf(transaction: Transaction, workspaceId: string) {
  const [workspace] = await transaction
    .select({ defaultCurrency: workspaces.defaultCurrency })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return workspace!.defaultCurrency;
}

async function lockMember(transaction: Transaction, workspaceId: string, userId: string) {
  const [member] = await transaction
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)))
    .for("update");
  if (!member) throw new MemberNotFound();
}

async function lockProjectsBillingByPerson(transaction: Transaction, workspaceId: string) {
  const locked = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.billingMode, "person")))
    .orderBy(asc(projects.id))
    .for("update");
  return locked.map((project) => project.id);
}

async function rateStartingOn(transaction: Transaction, workspaceId: string, userId: string, startsOn: string) {
  const [rate] = await transaction
    .select({ amount: memberRates.hourlyRateAmount, currency: memberRates.hourlyRateCurrency })
    .from(memberRates)
    .where(and(eq(memberRates.workspaceId, workspaceId), eq(memberRates.userId, userId), eq(memberRates.startsOn, startsOn)));
  return rate && { userId, startsOn, hourlyRate: moneyOf(rate.amount, rate.currency) };
}

async function giveCoveredEntriesTheRate(
  transaction: Transaction,
  actor: Actor,
  projectIds: string[],
  userId: string,
  startsOn: string,
) {
  if (projectIds.length === 0) return [];
  const ratesByProject = await selectRates(transaction, actor.workspaceId, projectIds);
  const uninvoiced = await transaction
    .select()
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, actor.workspaceId),
        eq(timeEntries.userId, userId),
        inArray(timeEntries.projectId, projectIds),
        notInvoiced,
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
  const changed = [];
  for (const entry of uninvoiced) {
    const rate = rateOfEntry(ratesByProject.get(entry.projectId)!, entry);
    if (rate.by === "person" && rate.startsOn === startsOn) {
      changed.push(...(await giveEntriesTheRate(transaction, actor, [entry], rate.hourlyRate)));
    }
  }
  return changed;
}
