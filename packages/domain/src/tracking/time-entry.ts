import { and, asc, clients, desc, eq, projects, projectTasks, tasks, timeEntries, type Transaction } from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { readDuration } from "./duration";
import { isUuid, type Money, type Project } from "./project";
import type { Task } from "./task";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";

export interface EntryDetails {
  projectId: string;
  taskId?: string | null | undefined;
  date: string;
  note?: string | null | undefined;
}

export type TimerDetails = EntryDetails;

export interface TimeEntryDetails extends EntryDetails {
  duration: string;
}

const noProject = "A time entry needs a project.";
const unavailableTask = "Choose a task that is available on this project.";
const archivedTask = "This task is archived and can no longer be chosen.";

export interface TimeEntry {
  id: string;
  date: string;
  durationMinutes: number | null;
  startsAt: string | null;
  note: string | null;
  project: Pick<Project, "id" | "name" | "client">;
  hourlyRate: Money;
  task: Task | null;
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
    taskId: row.taskId,
    date: row.date,
    durationMinutes: row.durationMinutes,
    note: row.note,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    hourlyRate: { amount: row.hourlyRateAmount, currency: row.hourlyRateCurrency },
  };
}

function problemsOf({ projectId, taskId, date }: EntryDetails) {
  return {
    projectId: isUuid(projectId) ? undefined : noProject,
    taskId: !taskId || isUuid(taskId) ? undefined : unavailableTask,
    date: isCalendarDate(date) ? undefined : "A time entry needs a date, such as 2026-12-04.",
  };
}

function cleaned({ projectId, taskId, date, note }: EntryDetails) {
  return { projectId, taskId: taskId || null, date, note: note?.trim() || null };
}

export function validatedTimerDetails(details: TimerDetails) {
  rejectInvalid<keyof TimerDetails>(problemsOf(details));
  return cleaned(details);
}

export function validatedDetails(details: TimeEntryDetails) {
  const durationRead = readDuration(details.duration);
  rejectInvalid<keyof TimeEntryDetails>({ ...problemsOf(details), duration: durationRead.problem });
  return { ...cleaned(details), durationMinutes: durationRead.minutes! };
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

export async function projectAndRate(transaction: Transaction, workspaceId: string, projectId: string) {
  const [project] = await transaction
    .select({
      projectId: projects.id,
      hourlyRateAmount: projects.hourlyRateAmount,
      hourlyRateCurrency: projects.hourlyRateCurrency,
    })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)));
  if (!project) throw new InvalidInput<keyof TimeEntryDetails>({ projectId: noProject });
  return project;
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
      startsAt: timeEntries.startsAt,
      note: timeEntries.note,
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      amount: timeEntries.hourlyRateAmount,
      currency: timeEntries.hourlyRateCurrency,
      invoiceLineId: timeEntries.invoiceLineId,
      taskId: tasks.id,
      taskName: tasks.name,
      taskBillable: tasks.billable,
      taskArchived: tasks.archived,
    })
    .from(timeEntries)
    .innerJoin(projects, and(eq(projects.workspaceId, timeEntries.workspaceId), eq(projects.id, timeEntries.projectId)))
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .leftJoin(tasks, and(eq(tasks.workspaceId, timeEntries.workspaceId), eq(tasks.id, timeEntries.taskId)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.userId, userId),
        entryId === undefined ? undefined : eq(timeEntries.id, entryId),
      ),
    )
    .orderBy(desc(timeEntries.date), asc(timeEntries.createdAt));
  return rows.map(
    ({ startsAt, projectId, projectName, clientId, clientName, amount, currency, invoiceLineId, taskId, taskName, taskBillable, taskArchived, ...entry }) => ({
      ...entry,
      startsAt: startsAt?.toISOString() ?? null,
      project: { id: projectId, name: projectName, client: { id: clientId, name: clientName } },
      hourlyRate: { amount, currency: currency as Money["currency"] },
      task: taskId === null ? null : { id: taskId, name: taskName!, billable: taskBillable!, archived: taskArchived! },
      onInvoice: invoiceLineId !== null,
    }),
  );
}
