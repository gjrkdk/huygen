import { and, asc, clients, desc, eq, projects, timeEntries, type Transaction } from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { readDuration } from "./duration";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";
import type { Money, Project } from "./project";

export interface TimeEntryDetails {
  date: string;
  duration: string;
  note?: string | null | undefined;
}

export interface TimeEntry {
  id: string;
  date: string;
  durationMinutes: number;
  note: string | null;
  project: Pick<Project, "id" | "name" | "client">;
  hourlyRate: Money;
  onInvoice: boolean;
}

export function entryOf(actor: Actor, entryId: string) {
  return and(
    eq(timeEntries.workspaceId, actor.workspaceId),
    eq(timeEntries.userId, actor.userId),
    eq(timeEntries.id, entryId),
  );
}

export async function lockedEditableEntry(transaction: Transaction, actor: Actor, entryId: string) {
  const [entry] = await transaction.select().from(timeEntries).where(entryOf(actor, entryId)).for("update");
  if (!entry) throw new TimeEntryNotFound();
  if (entry.invoiceLineId) throw new TimeEntryOnInvoice();
  return entry;
}

export function auditValuesOf(row: typeof timeEntries.$inferSelect) {
  return {
    userId: row.userId,
    projectId: row.projectId,
    date: row.date,
    durationMinutes: row.durationMinutes,
    note: row.note,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    hourlyRate: { amount: row.hourlyRateAmount, currency: row.hourlyRateCurrency },
  };
}

export function validatedDetails(
  { date, duration, note }: TimeEntryDetails,
  otherProblems: Partial<Record<string, string | undefined>> = {},
) {
  const durationRead = readDuration(duration);
  rejectInvalid({
    ...otherProblems,
    date: isCalendarDate(date) ? undefined : "A time entry needs a date, such as 2026-12-04.",
    duration: durationRead.problem,
  });
  return { date, durationMinutes: durationRead.minutes!, note: note?.trim() || null };
}

export async function selectTimeEntries(
  transaction: Transaction,
  workspaceId: string,
  userId: string,
  entryId?: string,
): Promise<TimeEntry[]> {
  const rows = await transaction
    .select({
      id: timeEntries.id,
      date: timeEntries.date,
      durationMinutes: timeEntries.durationMinutes,
      note: timeEntries.note,
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      amount: timeEntries.hourlyRateAmount,
      currency: timeEntries.hourlyRateCurrency,
      invoiceLineId: timeEntries.invoiceLineId,
    })
    .from(timeEntries)
    .innerJoin(projects, and(eq(projects.workspaceId, timeEntries.workspaceId), eq(projects.id, timeEntries.projectId)))
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.userId, userId),
        entryId === undefined ? undefined : eq(timeEntries.id, entryId),
      ),
    )
    .orderBy(desc(timeEntries.date), asc(timeEntries.createdAt));
  return rows.map(({ projectId, projectName, clientId, clientName, amount, currency, invoiceLineId, ...entry }) => ({
    ...entry,
    project: { id: projectId, name: projectName, client: { id: clientId, name: clientName } },
    hourlyRate: { amount, currency: currency as Money["currency"] },
    onInvoice: invoiceLineId !== null,
  }));
}
