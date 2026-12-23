import { and, asc, clients, desc, eq, gte, inArray, isNull, lte, members, projects, projectTasks, sql, tasks, timeEntries, users, type SQL, type TimeEntrySource, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import { refuseUnlessAdmin } from "../identity/admins-only";
import { appOf } from "../identity/channel";
import type { Actor } from "../identity/identity";
import { activeMembership, membershipOfEntry, personColumns, shownNameOf, userOfMembership } from "../identity/person";
import { isAdmin } from "../identity/roles";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { readDuration, readStartAndEnd } from "./duration";
import { hourlyRateColumns, isUuid, moneyOf, type Money, type Project } from "./project";
import { rateOfEntry, selectRates } from "./project-rate";
import type { Task } from "./task";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryInvoicedElsewhere, TimeEntryOnInvoice } from "./time-entry-on-invoice";

export interface EntryDetails {
  projectId: string;
  taskId?: string | null | undefined;
  date: string;
  note?: string | null | undefined;
}

export type TimerDetails = EntryDetails;

export type TimerChange = Omit<EntryDetails, "date">;

interface EntryOnProject {
  userId: string;
  projectId: string;
  taskId: string | null;
  date: string;
}

export interface TimeEntryDetails extends EntryDetails {
  duration?: string | undefined;
  start?: string | undefined;
  end?: string | undefined;
}

export interface PersonFilter {
  personId?: string | undefined;
}

export type NewTimeEntry = TimeEntryDetails & PersonFilter;

export interface Person {
  id: string;
  name: string;
}

const noProject = "A time entry needs a project.";
export const unavailableTask = "Choose a task that is available on this project.";
const archivedTask = "This task is archived and can no longer be chosen.";

export interface TimeEntry {
  id: string;
  date: string;
  durationMinutes: number | null;
  minutesBeforeRun: number;
  startsAt: string | null;
  note: string | null;
  person: Person;
  project: Pick<Project, "id" | "name" | "client">;
  hourlyRate?: Money;
  task: Task | null;
  onInvoice: boolean;
  invoicedElsewhere: InvoicedElsewhere | null;
  source: TimeEntrySource;
  sourceApp: string | null;
}

function withoutRate(entry: TimeEntry): TimeEntry {
  const shown = { ...entry };
  delete shown.hourlyRate;
  return shown;
}

export interface InvoicedElsewhere {
  tool: string;
  number: string | null;
}

export const notInvoicedElsewhere = isNull(timeEntries.invoicedElsewhereIn);

export const notInvoiced = and(isNull(timeEntries.invoiceLineId), notInvoicedElsewhere);

function invoicedElsewhereOf(entry: { invoicedElsewhereIn: string | null; invoicedElsewhereNumber: string | null }): InvoicedElsewhere | null {
  return entry.invoicedElsewhereIn === null ? null : { tool: entry.invoicedElsewhereIn, number: entry.invoicedElsewhereNumber };
}

function isOnAnInvoice(entry: { invoiceLineId: string | null; invoicedElsewhereIn: string | null }) {
  return entry.invoiceLineId !== null || entry.invoicedElsewhereIn !== null;
}

export function sourceColumnsOf(actor: Actor) {
  return { source: actor.channel?.source ?? "web", sourceApp: appOf(actor) };
}

const noPerson = "Choose a person in this workspace.";

export function ownTime(actor: Actor) {
  return eq(timeEntries.userId, actor.userId);
}

export function timeInReachOf(actor: Actor) {
  return isAdmin(actor) ? sql`true` : ownTime(actor);
}

export function timeOfPerson(actor: Actor, { personId }: PersonFilter): SQL {
  if (personId === undefined) return timeInReachOf(actor);
  if (personId !== actor.userId) refuseUnlessAdmin(actor, "time");
  return eq(timeEntries.userId, personId);
}

export async function personToLogFor(transaction: Transaction, actor: Actor, { personId }: PersonFilter) {
  if (personId === undefined || personId === actor.userId) return actor.userId;
  refuseUnlessAdmin(actor, "time");
  const [member] = await transaction
    .select({ userId: members.userId })
    .from(members)
    .where(activeMembership(actor.workspaceId, personId));
  if (!member) throw new InvalidInput<keyof NewTimeEntry>({ personId: noPerson });
  return member.userId;
}

function entryAmong(actor: Actor, people: SQL, entryId: string): SQL {
  return and(eq(timeEntries.workspaceId, actor.workspaceId), people, eq(timeEntries.id, entryId))!;
}

export function entryOf(actor: Actor, entryId: string) {
  return entryAmong(actor, ownTime(actor), entryId);
}

export function entryInReachOf(actor: Actor, entryId: string) {
  return entryAmong(actor, timeInReachOf(actor), entryId);
}

export async function lockedEditableEntry(transaction: Transaction, which: SQL) {
  const [entry] = await transaction.select().from(timeEntries).where(which).for("update");
  if (!entry) throw new TimeEntryNotFound();
  const invoicedElsewhere = invoicedElsewhereOf(entry);
  if (invoicedElsewhere) throw new TimeEntryInvoicedElsewhere(invoicedElsewhere);
  if (entry.invoiceLineId !== null) throw new TimeEntryOnInvoice();
  return entry;
}

export function auditValuesOf(row: typeof timeEntries.$inferSelect) {
  return {
    userId: row.userId,
    projectId: row.projectId,
    taskId: row.taskId,
    date: row.date,
    durationMinutes: row.durationMinutes,
    minutesBeforeRun: row.minutesBeforeRun,
    note: row.note,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    hourlyRate: { amount: row.hourlyRateAmount, currency: row.hourlyRateCurrency },
  };
}

function changeProblemsOf({ projectId, taskId }: TimerChange) {
  return {
    projectId: isUuid(projectId) ? undefined : noProject,
    taskId: !taskId || isUuid(taskId) ? undefined : unavailableTask,
  };
}

function problemsOf(details: EntryDetails) {
  return {
    ...changeProblemsOf(details),
    date: isCalendarDate(details.date) ? undefined : "A time entry needs a date, such as 2026-12-04.",
  };
}

function cleanedChange({ projectId, taskId, note }: TimerChange) {
  return { projectId, taskId: taskId || null, note: note?.trim() || null };
}

function cleaned(details: EntryDetails) {
  return { ...cleanedChange(details), date: details.date };
}

export function validatedTimerChange(change: TimerChange) {
  rejectInvalid<keyof TimerChange>(changeProblemsOf(change));
  return cleanedChange(change);
}

export function validatedTimerDetails(details: TimerDetails) {
  rejectInvalid<keyof TimerDetails>(problemsOf(details));
  return cleaned(details);
}

const noDuration = "Give a duration, or a start and an end such as 09:00 and 10:30.";
const durationAndTimes = "Give either a duration or a start and an end, not both.";

function readTime({ duration, start, end }: TimeEntryDetails) {
  const fromTimes = start !== undefined || end !== undefined;
  if (duration !== undefined && fromTimes) return { problems: { duration: durationAndTimes } };
  if (fromTimes) {
    const read = readStartAndEnd(start, end);
    return { minutes: read.minutes, problems: read.problems };
  }
  if (duration === undefined) return { problems: { duration: noDuration } };
  const read = readDuration(duration);
  return { minutes: read.minutes, problems: { duration: read.problem } };
}

export function validatedDetails(details: TimeEntryDetails) {
  const time = readTime(details);
  rejectInvalid<keyof TimeEntryDetails>({ ...problemsOf(details), ...time.problems });
  return { ...cleaned(details), durationMinutes: time.minutes! };
}

export async function rejectUnavailableTask(
  transaction: Transaction,
  workspaceId: string,
  { projectId, taskId }: { projectId: string; taskId: string | null },
) {
  if (!taskId) return;
  const [available] = await transaction
    .select({ archived: tasks.archived })
    .from(projectTasks)
    .innerJoin(tasks, and(eq(tasks.workspaceId, projectTasks.workspaceId), eq(tasks.id, projectTasks.taskId)))
    .where(
      and(
        eq(projectTasks.workspaceId, workspaceId),
        eq(projectTasks.projectId, projectId),
        eq(projectTasks.taskId, taskId),
      ),
    )
    .for("share");
  if (!available) throw new InvalidInput<keyof TimeEntryDetails>({ taskId: unavailableTask });
  if (available.archived) throw new InvalidInput<keyof TimeEntryDetails>({ taskId: archivedTask });
}

export async function lockProjectAgainstRateChanges(transaction: Transaction, workspaceId: string, projectId: string) {
  const [locked] = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .for("key share");
  return locked;
}

export async function projectAndRate(
  transaction: Transaction,
  workspaceId: string,
  entry: EntryOnProject,
) {
  await lockProjectAgainstRateChanges(transaction, workspaceId, entry.projectId);
  const rates = (await selectRates(transaction, workspaceId, [entry.projectId])).get(entry.projectId);
  if (!rates || rates.project.newestFirst.length === 0) throw new InvalidInput<keyof TimeEntryDetails>({ projectId: noProject });
  return { projectId: entry.projectId, ...hourlyRateColumns(rateOfEntry(rates, entry).hourlyRate) };
}

export async function checkedProjectChange(
  transaction: Transaction,
  workspaceId: string,
  before: EntryOnProject,
  change: Omit<EntryOnProject, "userId">,
) {
  const keepsTask = change.projectId === before.projectId && change.taskId === before.taskId;
  const newProjectAndRate =
    keepsTask && change.date === before.date
      ? {}
      : await projectAndRate(transaction, workspaceId, { ...change, userId: before.userId });
  if (!keepsTask) await rejectUnavailableTask(transaction, workspaceId, change);
  return newProjectAndRate;
}

export async function selectTimeEntries(
  transaction: Transaction,
  actor: Actor,
  { entryId, entryIds, from, to, people = ownTime(actor) }: { entryId?: string; entryIds?: string[]; from?: string; to?: string; people?: SQL } = {},
): Promise<TimeEntry[]> {
  const rows = await transaction
    .select({
      id: timeEntries.id,
      date: timeEntries.date,
      durationMinutes: timeEntries.durationMinutes,
      minutesBeforeRun: timeEntries.minutesBeforeRun,
      startsAt: timeEntries.startsAt,
      note: timeEntries.note,
      personId: timeEntries.userId,
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      amount: timeEntries.hourlyRateAmount,
      currency: timeEntries.hourlyRateCurrency,
      invoiceLineId: timeEntries.invoiceLineId,
      invoicedElsewhereIn: timeEntries.invoicedElsewhereIn,
      invoicedElsewhereNumber: timeEntries.invoicedElsewhereNumber,
      taskId: tasks.id,
      taskName: tasks.name,
      taskBillable: tasks.billable,
      taskArchived: tasks.archived,
      source: timeEntries.source,
      sourceApp: timeEntries.sourceApp,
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
        eq(timeEntries.workspaceId, actor.workspaceId),
        people,
        entryId === undefined ? undefined : eq(timeEntries.id, entryId),
        entryIds === undefined ? undefined : inArray(timeEntries.id, entryIds),
        from === undefined ? undefined : gte(timeEntries.date, from),
        to === undefined ? undefined : lte(timeEntries.date, to),
      ),
    )
    .orderBy(desc(timeEntries.date), asc(timeEntries.createdAt));
  const entries = rows.map(
    ({
      startsAt,
      personId,
      personName,
      projectId,
      projectName,
      clientId,
      clientName,
      amount,
      currency,
      invoiceLineId,
      invoicedElsewhereIn,
      invoicedElsewhereNumber,
      taskId,
      taskName,
      taskBillable,
      taskArchived,
      personRemoved,
      ...entry
    }) => ({
      ...entry,
      startsAt: startsAt?.toISOString() ?? null,
      person: { id: personId, name: shownNameOf({ personName, personRemoved }) },
      project: { id: projectId, name: projectName, client: { id: clientId, name: clientName } },
      hourlyRate: moneyOf(amount, currency),
      task: taskId === null ? null : { id: taskId, name: taskName!, billable: taskBillable!, archived: taskArchived! },
      onInvoice: isOnAnInvoice({ invoiceLineId, invoicedElsewhereIn }),
      invoicedElsewhere: invoicedElsewhereOf({ invoicedElsewhereIn, invoicedElsewhereNumber }),
    }),
  );
  return isAdmin(actor) ? entries : entries.map(withoutRate);
}

export async function giveEntriesTheRate(
  transaction: Transaction,
  actor: Actor,
  entries: (typeof timeEntries.$inferSelect)[],
  rate: Money,
) {
  const changing = entries.filter(
    (entry) => entry.hourlyRateAmount !== rate.amount || entry.hourlyRateCurrency !== rate.currency,
  );
  if (changing.length === 0) return [];
  const changed = await transaction
    .update(timeEntries)
    .set(hourlyRateColumns(rate))
    .where(
      and(
        eq(timeEntries.workspaceId, actor.workspaceId),
        inArray(
          timeEntries.id,
          changing.map((entry) => entry.id),
        ),
      ),
    )
    .returning();
  const changedById = new Map(changed.map((entry) => [entry.id, entry]));
  for (const before of changing) {
    await recordAudit(transaction, actor, {
      action: "time_entry.changed",
      subjectId: before.id,
      before: auditValuesOf(before),
      after: auditValuesOf(changedById.get(before.id)!),
    });
  }
  return changing.map(({ id, date, hourlyRateAmount, hourlyRateCurrency }) => ({
    id,
    date,
    previousHourlyRate: moneyOf(hourlyRateAmount, hourlyRateCurrency),
  }));
}

export async function shownEntryInReach(transaction: Transaction, actor: Actor, entryId: string) {
  const [entry] = await selectTimeEntries(transaction, actor, { entryId, people: timeInReachOf(actor) });
  return entry!;
}

export function lockedUninvoicedEntries(transaction: Transaction, workspaceId: string, which: SQL | undefined) {
  return transaction
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), which, notInvoiced))
    .orderBy(asc(timeEntries.date), asc(timeEntries.createdAt))
    .for("update");
}

export async function giveEachEntryItsRate(
  transaction: Transaction,
  actor: Actor,
  entries: (typeof timeEntries.$inferSelect)[],
  rateOf: (entry: typeof timeEntries.$inferSelect) => Money | undefined,
) {
  const changed = [];
  for (const entry of entries) {
    const rate = rateOf(entry);
    if (rate) changed.push(...(await giveEntriesTheRate(transaction, actor, [entry], rate)));
  }
  return changed;
}

export function minutesCounted(entry: TimeEntry) {
  return entry.durationMinutes ?? entry.minutesBeforeRun;
}
