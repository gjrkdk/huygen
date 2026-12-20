import { createHash } from "node:crypto";
import {
  and,
  calendarChoices,
  calendarDecisions,
  enterMemberUser,
  eq,
  gt,
  inArray,
  inWorkspace,
  isNotNull,
  lt,
  or,
  projectTasks,
  sql,
  tasks,
  timeEntries,
  type CalendarChoiceKind,
  type CalendarDecisionKind,
  type CalendarProvider,
  type Database,
  type Transaction,
} from "@huygen/db";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { addDays, isCalendarDate } from "../../calendar-date";
import type { Actor } from "../../identity/identity";
import { rejectInvalid } from "../../invalid-input";
import { addTimeEntryIn, type CalendarOrigin } from "../add-time-entry";
import { elapsedMinutes, readStartAndEnd } from "../duration";
import type { NewTimeEntry, TimeEntry } from "../time-entry";
import type { Calendar, CalendarEvent, CalendarRange, SourcedCalendarEvent } from "./calendar";
import { isTimeZone, localDateOf, localTimeOf, momentAt, startOfDayIn } from "./local-time";

export interface SuggestionDay {
  date: string;
  timeZone: string;
}

export interface CalendarSuggestion {
  eventId: string;
  calendar: CalendarProvider;
  title: string;
  date: string;
  start: string;
  end: string;
  minutes: number;
  startsAt: string;
  endsAt: string;
  projectId: string | null;
  taskId: string | null;
}

export interface SuggestionChange {
  projectId: string;
  taskId?: string | null | undefined;
  start?: string | undefined;
  end?: string | undefined;
  note?: string | null | undefined;
}

export interface SuggestionApproval extends SuggestionDay, SuggestionChange {
  eventId: string;
}

interface SuggestedEvent {
  event: SourcedCalendarEvent;
  suggestion: CalendarSuggestion;
}

export interface SuggestionIgnoring extends SuggestionDay {
  eventId: string;
}

export class CalendarSuggestionNotFound extends Error {
  constructor() {
    super("This event is no longer a suggestion. It may have changed in your calendar, or it was approved or ignored already.");
  }
}

export const suggestedDaysBefore = 7;

function validatedDay({ date, timeZone }: SuggestionDay) {
  rejectInvalid<keyof SuggestionDay>({
    date: isCalendarDate(date) ? undefined : "Give a date such as 2026-12-18.",
    timeZone: isTimeZone(timeZone) ? undefined : "Give a time zone such as Europe/Amsterdam.",
  });
  return { date, timeZone };
}

function rangeOf({ date, timeZone }: SuggestionDay): CalendarRange {
  return { from: startOfDayIn(addDays(date, -suggestedDaysBefore), timeZone), to: startOfDayIn(addDays(date, 1), timeZone) };
}

interface TimedHour {
  startsAt: Date;
  endsAt: Date;
}

const longestEvent = 24 * 60 * 60 * 1000;

function startsWithin(event: CalendarEvent, { from, to }: CalendarRange) {
  return event.startsAt >= from && event.startsAt < to;
}

function overlapsAny(event: CalendarEvent, hours: TimedHour[]) {
  return hours.some((hour) => event.startsAt < hour.endsAt && hour.startsAt < event.endsAt);
}

function isSuggestible(event: CalendarEvent, range: CalendarRange, hours: TimedHour[]) {
  return (
    startsWithin(event, range) &&
    !event.allDay &&
    !event.declined &&
    !event.free &&
    event.endsAt.getTime() - event.startsAt.getTime() <= longestEvent &&
    !overlapsAny(event, hours)
  );
}

async function timedHoursOf(transaction: Transaction, actor: Actor, { from, to }: CalendarRange): Promise<TimedHour[]> {
  const rows = await transaction
    .select({ startsAt: timeEntries.startsAt, endsAt: timeEntries.endsAt })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, actor.workspaceId),
        eq(timeEntries.userId, actor.userId),
        isNotNull(timeEntries.startsAt),
        isNotNull(timeEntries.endsAt),
        lt(timeEntries.startsAt, new Date(to.getTime() + longestEvent)),
        gt(timeEntries.endsAt, from),
      ),
    );
  return rows.map(({ startsAt, endsAt }) => ({ startsAt: startsAt!, endsAt: endsAt! }));
}

interface Destination {
  projectId: string;
  taskId: string | null;
}

interface ChoiceKey {
  kind: CalendarChoiceKind;
  key: string;
}

function titleKeyOf(title: string) {
  const trimmed = title.trim();
  return trimmed ? createHash("sha256").update(trimmed).digest("hex") : null;
}

function choiceKeysOf({ calendar, seriesId, title }: SourcedCalendarEvent): ChoiceKey[] {
  const titleKey = titleKeyOf(title);
  return [
    ...(seriesId ? [{ kind: "series" as const, key: `${calendar} ${seriesId}` }] : []),
    ...(titleKey ? [{ kind: "title" as const, key: titleKey }] : []),
  ];
}

function choiceIdOf({ kind, key }: ChoiceKey) {
  return `${kind} ${key}`;
}

async function choicesAmong(transaction: Transaction, actor: Actor, events: SourcedCalendarEvent[]) {
  const keys = events.flatMap(choiceKeysOf);
  if (keys.length === 0) return new Map<string, Destination>();
  const rows = await transaction
    .select({ kind: calendarChoices.kind, key: calendarChoices.key, projectId: calendarChoices.projectId, availableTaskId: tasks.id })
    .from(calendarChoices)
    .leftJoin(
      projectTasks,
      and(
        eq(projectTasks.workspaceId, calendarChoices.workspaceId),
        eq(projectTasks.projectId, calendarChoices.projectId),
        eq(projectTasks.taskId, calendarChoices.taskId),
      ),
    )
    .leftJoin(tasks, and(eq(tasks.workspaceId, projectTasks.workspaceId), eq(tasks.id, projectTasks.taskId), eq(tasks.archived, false)))
    .where(
      and(
        eq(calendarChoices.workspaceId, actor.workspaceId),
        eq(calendarChoices.userId, actor.userId),
        or(
          ...keys.map(({ kind, key }) => and(eq(calendarChoices.kind, kind), eq(calendarChoices.key, key))),
        ),
      ),
    );
  return new Map(rows.map((row) => [choiceIdOf(row), { projectId: row.projectId, taskId: row.availableTaskId }]));
}

function destinationOf(event: SourcedCalendarEvent, choices: Map<string, Destination>): Destination | null {
  for (const key of choiceKeysOf(event)) {
    const chosen = choices.get(choiceIdOf(key));
    if (chosen) return chosen;
  }
  return null;
}

async function remember(transaction: Transaction, actor: Actor, event: SourcedCalendarEvent, { projectId, taskId }: Destination) {
  const keys = choiceKeysOf(event);
  if (keys.length === 0) return;
  await transaction
    .insert(calendarChoices)
    .values(keys.map(({ kind, key }) => ({ workspaceId: actor.workspaceId, userId: actor.userId, kind, key, projectId, taskId })))
    .onConflictDoUpdate({
      target: [calendarChoices.workspaceId, calendarChoices.userId, calendarChoices.kind, calendarChoices.key],
      set: { projectId, taskId, chosenAt: sql`now()` },
    });
}

function suggestionOf(event: SourcedCalendarEvent, timeZone: string, destination: Destination | null): CalendarSuggestion {
  return {
    eventId: event.id,
    calendar: event.calendar,
    title: event.title,
    date: localDateOf(event.startsAt, timeZone),
    start: localTimeOf(event.startsAt, timeZone),
    end: localTimeOf(event.endsAt, timeZone),
    minutes: elapsedMinutes(event.startsAt, event.endsAt),
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    projectId: destination?.projectId ?? null,
    taskId: destination?.taskId ?? null,
  };
}

function asUser<T>(database: Database, actor: Actor, work: (transaction: Transaction) => Promise<T>) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await enterMemberUser(transaction, actor.userId);
    return work(transaction);
  });
}

function decisionKeyOf(calendar: CalendarProvider, eventId: string) {
  return `${calendar} ${eventId}`;
}

async function decidedAmong(transaction: Transaction, actor: Actor, events: SourcedCalendarEvent[]) {
  if (events.length === 0) return new Set<string>();
  const decided = await transaction
    .select({ calendar: calendarDecisions.calendar, eventId: calendarDecisions.eventId })
    .from(calendarDecisions)
    .where(
      and(
        eq(calendarDecisions.userId, actor.userId),
        inArray(
          calendarDecisions.eventId,
          events.map(({ id }) => id),
        ),
      ),
    );
  return new Set(decided.map(({ calendar, eventId }) => decisionKeyOf(calendar, eventId)));
}

async function suggestedEvents(database: Database, actor: Actor, source: Calendar, day: SuggestionDay) {
  const range = rangeOf(day);
  const events = await source.eventsOf(actor.userId, range);
  const { hours, decided, choices } = await asUser(database, actor, async (transaction) => ({
    hours: await timedHoursOf(transaction, actor, range),
    decided: await decidedAmong(transaction, actor, events),
    choices: await choicesAmong(transaction, actor, events),
  }));
  return events
    .filter((event) => isSuggestible(event, range, hours) && !decided.has(decisionKeyOf(event.calendar, event.id)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((event) => ({ event, suggestion: suggestionOf(event, day.timeZone, destinationOf(event, choices)) }));
}

async function suggestedEvent(database: Database, actor: Actor, source: Calendar, day: SuggestionDay, eventId: string) {
  const suggested = (await suggestedEvents(database, actor, source, day)).find(({ event }) => event.id === eventId);
  if (!suggested) throw new CalendarSuggestionNotFound();
  return suggested;
}

async function decide(transaction: Transaction, actor: Actor, { calendar, id: eventId }: SourcedCalendarEvent, decision: CalendarDecisionKind) {
  await refuseWhileReadOnly(transaction, actor);
  const [decided] = await transaction
    .insert(calendarDecisions)
    .values({ userId: actor.userId, calendar, eventId, decision })
    .onConflictDoNothing()
    .returning({ eventId: calendarDecisions.eventId });
  if (!decided) throw new CalendarSuggestionNotFound();
}

function durationOf(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

interface HourOfSuggestion {
  hour: NewTimeEntry;
  origin: CalendarOrigin;
}

function hourAsSuggested({ event, suggestion }: SuggestedEvent, destination: Destination): HourOfSuggestion {
  return {
    hour: { ...destination, date: suggestion.date, note: event.title, duration: durationOf(suggestion.minutes) },
    origin: { startsAt: event.startsAt, endsAt: event.endsAt },
  };
}

function hourAsChanged(suggested: SuggestedEvent, { projectId, taskId, start, end, note }: SuggestionChange, timeZone: string): HourOfSuggestion {
  const asSuggested = hourAsSuggested(suggested, { projectId, taskId: taskId || null });
  const withNote = { ...asSuggested.hour, note: note === undefined ? asSuggested.hour.note : note };
  if (start === undefined && end === undefined) return { ...asSuggested, hour: withNote };
  const times = readStartAndEnd(start, end);
  rejectInvalid<keyof SuggestionChange>(times.problems ?? {});
  const { date } = suggested.suggestion;
  return {
    hour: { ...withNote, duration: undefined, start, end },
    origin: { startsAt: momentAt(date, times.from!, timeZone), endsAt: momentAt(date, times.to!, timeZone) },
  };
}

async function approveIn(transaction: Transaction, actor: Actor, event: SourcedCalendarEvent, { hour, origin }: HourOfSuggestion) {
  await decide(transaction, actor, event, "approved");
  const entry = await addTimeEntryIn(transaction, actor, hour, origin);
  await remember(transaction, actor, event, { projectId: entry.project.id, taskId: entry.task?.id ?? null });
  return entry;
}

export async function listCalendarSuggestions(database: Database, actor: Actor, source: Calendar, input: SuggestionDay) {
  const day = validatedDay(input);
  return (await suggestedEvents(database, actor, source, day)).map(({ suggestion }) => suggestion);
}

export async function approveCalendarSuggestion(database: Database, actor: Actor, source: Calendar, input: SuggestionApproval) {
  const day = validatedDay(input);
  const suggested = await suggestedEvent(database, actor, source, day, input.eventId);
  const hour = hourAsChanged(suggested, input, day.timeZone);
  return asUser(database, actor, (transaction) => approveIn(transaction, actor, suggested.event, hour));
}

export async function approveAllCalendarSuggestions(database: Database, actor: Actor, source: Calendar, input: SuggestionDay) {
  const day = validatedDay(input);
  const ready = (await suggestedEvents(database, actor, source, day)).filter(({ suggestion }) => suggestion.date === day.date && suggestion.projectId);
  return asUser(database, actor, async (transaction) => {
    const entries: TimeEntry[] = [];
    const approved: TimedHour[] = [];
    for (const suggested of ready) {
      if (overlapsAny(suggested.event, approved)) continue;
      const destination = { projectId: suggested.suggestion.projectId!, taskId: suggested.suggestion.taskId };
      entries.push(await approveIn(transaction, actor, suggested.event, hourAsSuggested(suggested, destination)));
      approved.push(suggested.event);
    }
    return entries;
  });
}

export async function ignoreCalendarSuggestion(database: Database, actor: Actor, source: Calendar, input: SuggestionIgnoring) {
  const day = validatedDay(input);
  const { event } = await suggestedEvent(database, actor, source, day, input.eventId);
  await asUser(database, actor, (transaction) => decide(transaction, actor, event, "ignored"));
}

export async function forgetCalendarDecisionsOf(transaction: Transaction, userId: string) {
  await transaction.delete(calendarDecisions).where(eq(calendarDecisions.userId, userId));
}
