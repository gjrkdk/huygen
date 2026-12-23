import { and, enterMemberUser, eq, gt, inWorkspace, isNotNull, lt, projectTasks, tasks, timeEntries, type Database, type Transaction } from "@huygen/db";
import { addDays, isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import type { SuggestionOrigin } from "./add-time-entry";
import { isTaskOnProject, isUnarchivedTask } from "./available-task";
import { isTimeZone, momentAt, startOfDayIn } from "./calendar/local-time";
import { elapsedMinutes, readStartAndEnd, type PlacedInTime } from "./duration";
import type { NewTimeEntry } from "./time-entry";
import type { TimePeriod } from "./time-overview";

export interface SuggestionDay {
  date: string;
  timeZone: string;
}

export interface SuggestionChange {
  projectId: string;
  taskId?: string | null | undefined;
  start?: string | undefined;
  end?: string | undefined;
  note?: string | null | undefined;
}

export interface QuestionAnswer extends SuggestionChange {
  duration?: string | undefined;
}

export interface Destination {
  projectId: string;
  taskId: string | null;
}

export function sharedDestinationOf(destinations: (Destination | null)[]): Destination | null {
  const [first, ...others] = destinations;
  if (!first || others.some((other) => other?.projectId !== first.projectId)) return null;
  return { projectId: first.projectId, taskId: others.every((other) => other?.taskId === first.taskId) ? first.taskId : null };
}

interface Suggested {
  suggestion: { date: string; projectId: string | null; taskId: string | null };
}

export type Ready<Suggestion extends Suggested> = Suggestion & { destination: Destination };

export interface TimeRange {
  from: Date;
  to: Date;
}

export interface TimeSpan {
  startsAt: Date;
  endsAt: Date;
}

export interface TimedHour extends TimeSpan {
  id: string;
  destination: Destination;
}

export const suggestedDaysBefore = 7;

export const longestSuggestion = 24 * 60 * 60 * 1000;

export function timeZoneProblem(timeZone: string) {
  return isTimeZone(timeZone) ? undefined : "Give a time zone such as Europe/Amsterdam.";
}

export function validatedDay({ date, timeZone }: SuggestionDay) {
  rejectInvalid<keyof SuggestionDay>({
    date: isCalendarDate(date) ? undefined : "Give a date such as 2026-12-18.",
    timeZone: timeZoneProblem(timeZone),
  });
  return { date, timeZone };
}

export function readyOn<Suggestion extends Suggested>({ date }: SuggestionDay, suggested: Suggestion): Ready<Suggestion>[] {
  const { projectId, taskId, date: startsOn } = suggested.suggestion;
  return projectId !== null && startsOn === date ? [{ ...suggested, destination: { projectId, taskId } }] : [];
}

const earliestReach = "1970-01-01";
const latestReach = "9999-12-30";

function withinReach(date: string) {
  if (date < earliestReach) return earliestReach;
  return date > latestReach ? latestReach : date;
}

export function rangeOfPeriod({ from, to }: TimePeriod, timeZone: string): TimeRange {
  return { from: startOfDayIn(withinReach(from), timeZone), to: startOfDayIn(addDays(withinReach(to), 1), timeZone) };
}

export function rangeOf({ date, timeZone }: SuggestionDay, daysBefore = suggestedDaysBefore): TimeRange {
  return rangeOfPeriod({ from: addDays(date, -daysBefore), to: date }, timeZone);
}

export function startsWithin({ startsAt }: TimeSpan, { from, to }: TimeRange) {
  return startsAt >= from && startsAt < to;
}

export function overlapsAny(span: TimeSpan, others: TimeSpan[]) {
  return others.some((other) => span.startsAt < other.endsAt && other.startsAt < span.endsAt);
}

export async function timedHoursOf(transaction: Transaction, actor: Actor, { from, to }: TimeRange): Promise<TimedHour[]> {
  const rows = await transaction
    .select({ id: timeEntries.id, startsAt: timeEntries.startsAt, endsAt: timeEntries.endsAt, projectId: timeEntries.projectId, availableTaskId: tasks.id })
    .from(timeEntries)
    .leftJoin(projectTasks, isTaskOnProject(timeEntries))
    .leftJoin(tasks, isUnarchivedTask)
    .where(
      and(
        eq(timeEntries.workspaceId, actor.workspaceId),
        eq(timeEntries.userId, actor.userId),
        isNotNull(timeEntries.startsAt),
        isNotNull(timeEntries.endsAt),
        lt(timeEntries.startsAt, new Date(to.getTime() + longestSuggestion)),
        gt(timeEntries.endsAt, from),
      ),
    );
  return rows.map(({ id, startsAt, endsAt, projectId, availableTaskId }) => ({
    id,
    startsAt: startsAt!,
    endsAt: endsAt!,
    destination: { projectId, taskId: availableTaskId },
  }));
}

export function asUser<T>(database: Database, actor: Actor, work: (transaction: Transaction) => Promise<T>) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await enterMemberUser(transaction, actor.userId);
    return work(transaction);
  });
}

function durationOf(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export interface SuggestedHour extends SuggestionOrigin {
  date: string;
  note: string | null;
}

export interface HourOfSuggestion {
  hour: NewTimeEntry;
  origin: SuggestionOrigin;
}

export function changedTimesOf({ start, end }: Pick<SuggestionChange, "start" | "end">, date: string, timeZone: string, placed?: PlacedInTime): TimeSpan | null {
  if (start === undefined && end === undefined) return null;
  const times = readStartAndEnd(start, end, placed);
  rejectInvalid<keyof SuggestionChange>(times.problems ?? {});
  return { startsAt: momentAt(date, times.from!, timeZone), endsAt: momentAt(date, times.to!, timeZone) };
}

export function hourOf(
  { source, date, note: suggestedNote, startsAt, endsAt }: SuggestedHour,
  { projectId, taskId, start, end, duration, note = suggestedNote }: QuestionAnswer,
  timeZone: string,
): HourOfSuggestion {
  const details = { projectId, taskId: taskId || null, date, note };
  const changed = changedTimesOf({ start, end }, date, timeZone);
  if (!changed) {
    const hourDuration = startsAt && endsAt ? durationOf(elapsedMinutes(startsAt, endsAt)) : duration;
    return { hour: { ...details, duration: hourDuration }, origin: { source, startsAt, endsAt } };
  }
  return { hour: { ...details, duration, start, end }, origin: { source, ...changed } };
}
