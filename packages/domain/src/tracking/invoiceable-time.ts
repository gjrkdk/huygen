import {
  and,
  asc,
  clients,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  members,
  or,
  projects,
  tasks,
  timeEntries,
  users,
  type SQL,
  type Transaction,
} from "@huygen/db";
import type { Actor } from "../identity/identity";
import { membershipOfEntry, personColumns, personOf, userOfMembership } from "../identity/person";
import { moneyOf, type Money } from "./project";
import { rateOfEntry, selectRates } from "./project-rate";
import { giveEntriesTheRate, lockProjectAgainstRateChanges, notInvoiced } from "./time-entry";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";

export const invoiceable = and(
  notInvoiced,
  isNotNull(timeEntries.durationMinutes),
  or(isNull(timeEntries.taskId), eq(tasks.billable, true)),
);

export interface UninvoicedTimeEntry {
  id: string;
  date: string;
  durationMinutes: number;
  note: string | null;
  project: { id: string; name: string };
  task: { id: string; name: string } | null;
  hourlyRate: Money;
  person: string;
}

export type InvoicedTimeEntry = Pick<UninvoicedTimeEntry, "id" | "date" | "durationMinutes" | "note"> & {
  invoicedMinutes: number;
  person?: string;
};

export async function uninvoicedTimeEntries(
  transaction: Transaction,
  workspaceId: string,
  clientId: string,
  period: { from: string; to: string },
): Promise<UninvoicedTimeEntry[]> {
  const rows = await transaction
    .select({
      id: timeEntries.id,
      date: timeEntries.date,
      durationMinutes: timeEntries.durationMinutes,
      note: timeEntries.note,
      projectId: projects.id,
      projectName: projects.name,
      taskId: tasks.id,
      taskName: tasks.name,
      amount: timeEntries.hourlyRateAmount,
      currency: timeEntries.hourlyRateCurrency,
      ...personColumns,
    })
    .from(timeEntries)
    .innerJoin(members, membershipOfEntry)
    .innerJoin(users, userOfMembership)
    .innerJoin(projects, and(eq(projects.workspaceId, timeEntries.workspaceId), eq(projects.id, timeEntries.projectId)))
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .leftJoin(tasks, and(eq(tasks.workspaceId, timeEntries.workspaceId), eq(tasks.id, timeEntries.taskId)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        invoiceable,
        eq(clients.id, clientId),
        gte(timeEntries.date, period.from),
        lte(timeEntries.date, period.to),
      ),
    )
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update", { of: timeEntries });
  return rows.map(({ projectId, projectName, taskId, taskName, amount, currency, durationMinutes, personName, personEmail, personEndedAt, ...entry }) => ({
    ...entry,
    person: personOf({ personName, personEmail, personEndedAt }),
    durationMinutes: durationMinutes!,
    project: { id: projectId, name: projectName },
    task: taskId === null ? null : { id: taskId, name: taskName! },
    hourlyRate: moneyOf(amount, currency),
  }));
}

export async function claimTimeEntries(
  transaction: Transaction,
  workspaceId: string,
  invoiceLineId: string,
  entries: Pick<InvoicedTimeEntry, "id" | "invoicedMinutes">[],
) {
  const entryIdsByMinutes = new Map<number, string[]>();
  for (const { id, invoicedMinutes } of entries) {
    entryIdsByMinutes.set(invoicedMinutes, [...(entryIdsByMinutes.get(invoicedMinutes) ?? []), id]);
  }
  for (const [invoicedMinutes, entryIds] of entryIdsByMinutes) {
    const claimed = await transaction
      .update(timeEntries)
      .set({ invoiceLineId, invoicedMinutes })
      .where(
        and(
          eq(timeEntries.workspaceId, workspaceId),
          inArray(timeEntries.id, entryIds),
          notInvoiced,
        ),
      )
      .returning({ id: timeEntries.id });
    if (claimed.length !== new Set(entryIds).size) throw new TimeEntryOnInvoice();
  }
}

export async function timeEntriesOnInvoiceLines(
  transaction: Transaction,
  workspaceId: string,
  invoiceLineIds: string[],
): Promise<Map<string, InvoicedTimeEntry[]>> {
  const rows = await transaction
    .select({
      invoiceLineId: timeEntries.invoiceLineId,
      id: timeEntries.id,
      date: timeEntries.date,
      durationMinutes: timeEntries.durationMinutes,
      note: timeEntries.note,
      invoicedMinutes: timeEntries.invoicedMinutes,
      ...personColumns,
    })
    .from(timeEntries)
    .innerJoin(members, membershipOfEntry)
    .innerJoin(users, userOfMembership)
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.invoiceLineId, invoiceLineIds)))
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt));
  const entriesByLine = new Map<string, InvoicedTimeEntry[]>();
  for (const { invoiceLineId, durationMinutes, invoicedMinutes, personName, personEmail, personEndedAt, ...entry } of rows) {
    const person = personOf({ personName, personEmail, personEndedAt });
    const invoiced = { ...entry, durationMinutes: durationMinutes!, invoicedMinutes: invoicedMinutes!, person };
    entriesByLine.set(invoiceLineId!, [...(entriesByLine.get(invoiceLineId!) ?? []), invoiced]);
  }
  return entriesByLine;
}

export async function membersOfTimeEntries(transaction: Transaction, workspaceId: string, timeEntryIds: string[]) {
  const rows = await transaction
    .select({ id: timeEntries.id, userId: timeEntries.userId })
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.id, timeEntryIds)));
  return new Map(rows.map(({ id, userId }) => [id, userId]));
}

export function releaseTimeEntriesAtTheirValidRate(transaction: Transaction, actor: Actor, invoiceLineIds: string[]) {
  return releaseAtTheirValidRate(transaction, actor, inArray(timeEntries.invoiceLineId, invoiceLineIds));
}

export function releaseTimeEntryAtItsValidRate(transaction: Transaction, actor: Actor, timeEntryId: string) {
  return releaseAtTheirValidRate(transaction, actor, and(eq(timeEntries.id, timeEntryId), isNotNull(timeEntries.invoiceLineId)));
}

async function releaseAtTheirValidRate(transaction: Transaction, actor: Actor, entries: SQL | undefined) {
  const onTheLines = and(eq(timeEntries.workspaceId, actor.workspaceId), entries);
  const projectIds = [
    ...new Set(
      (await transaction.select({ projectId: timeEntries.projectId }).from(timeEntries).where(onTheLines)).map(
        (entry) => entry.projectId,
      ),
    ),
  ];
  for (const projectId of projectIds) await lockProjectAgainstRateChanges(transaction, actor.workspaceId, projectId);
  const released = await transaction.update(timeEntries).set({ invoiceLineId: null, invoicedMinutes: null }).where(onTheLines).returning();
  const ratesByProject = await selectRates(transaction, actor.workspaceId, projectIds);
  for (const entry of released) {
    await giveEntriesTheRate(transaction, actor, [entry], rateOfEntry(ratesByProject.get(entry.projectId)!, entry).hourlyRate);
  }
}
