import { inWorkspace, type Database } from "@huygen/db";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import type { Task } from "./task";
import { minutesCounted, selectTimeEntries, type TimeEntry } from "./time-entry";

export interface WeekCell {
  date: string;
  totalMinutes: number;
  editable: boolean;
  entry: { id: string; note: string | null } | null;
}

export interface WeekRow {
  project: TimeEntry["project"];
  task: Task | null;
  cells: WeekCell[];
  totalMinutes: number;
}

export interface Week {
  days: { date: string; totalMinutes: number }[];
  previousWeek: string;
  nextWeek: string;
  totalMinutes: number;
  rows: WeekRow[];
}

const dayInMilliseconds = 24 * 60 * 60 * 1000;

function daysAfter(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * dayInMilliseconds).toISOString().slice(0, 10);
}

function mondayOf(date: string) {
  const daysSinceMonday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return daysAfter(date, -daysSinceMonday);
}

function minutesOf(entries: TimeEntry[]) {
  return entries.reduce((total, entry) => total + minutesCounted(entry), 0);
}

function holdsAtMostOneChangeableEntry(entries: TimeEntry[]) {
  const [only] = entries;
  return entries.length === 0 || (entries.length === 1 && !only!.onInvoice && only!.durationMinutes !== null);
}

function cellOf(date: string, task: Task | null, entries: TimeEntry[]): WeekCell {
  const [only] = entries;
  const editable = !task?.archived && holdsAtMostOneChangeableEntry(entries);
  return {
    date,
    totalMinutes: minutesOf(entries),
    editable,
    entry: editable && only ? { id: only.id, note: only.note } : null,
  };
}

function rowKey(entry: TimeEntry) {
  return `${entry.project.id}/${entry.task?.id ?? ""}`;
}

function groupedByRow(entries: TimeEntry[]) {
  const groups = new Map<string, TimeEntry[]>();
  for (const entry of entries) groups.set(rowKey(entry), [...(groups.get(rowKey(entry)) ?? []), entry]);
  return groups;
}

function byProjectThenTask(a: WeekRow, b: WeekRow) {
  return (
    a.project.name.localeCompare(b.project.name) ||
    a.project.client.name.localeCompare(b.project.client.name) ||
    a.project.id.localeCompare(b.project.id) ||
    (a.task?.name ?? "").localeCompare(b.task?.name ?? "")
  );
}

export async function getWeek(database: Database, actor: Actor, date: string): Promise<Week> {
  rejectInvalid({ date: isCalendarDate(date) ? undefined : "Enter a date in the week, such as 2026-12-04." });
  const monday = mondayOf(date);
  const dates = Array.from({ length: 7 }, (_, day) => daysAfter(monday, day));
  const entries = await inWorkspace(database, actor.workspaceId, (transaction) =>
    selectTimeEntries(transaction, actor.workspaceId, actor.userId, { from: monday, to: daysAfter(monday, 6) }),
  );

  const rows = [...groupedByRow(entries).values()]
    .map((rowEntries) => {
      const { project, task } = rowEntries[0]!;
      return {
        project,
        task,
        cells: dates.map((day) => cellOf(day, task, rowEntries.filter((entry) => entry.date === day))),
        totalMinutes: minutesOf(rowEntries),
      };
    })
    .sort(byProjectThenTask);

  return {
    days: dates.map((day) => ({ date: day, totalMinutes: minutesOf(entries.filter((entry) => entry.date === day)) })),
    previousWeek: daysAfter(monday, -7),
    nextWeek: daysAfter(monday, 7),
    totalMinutes: minutesOf(entries),
    rows,
  };
}
