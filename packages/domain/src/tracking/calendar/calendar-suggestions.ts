import { and, calendarDecisions, type CalendarProvider, enterMemberUser, eq, gt, inArray, inWorkspace, isNotNull, lt, timeEntries, type CalendarDecisionKind, type Database, type Transaction } from "@huygen/db";
import { addDays, isCalendarDate } from "../../calendar-date";
import type { Actor } from "../../identity/identity";
import { rejectInvalid } from "../../invalid-input";
import { addTimeEntryIn, type CalendarOrigin } from "../add-time-entry";
import { elapsedMinutes, readStartAndEnd } from "../duration";
import type { NewTimeEntry } from "../time-entry";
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

function suggestionOf(event: SourcedCalendarEvent, timeZone: string): CalendarSuggestion {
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
  const { hours, decided } = await asUser(database, actor, async (transaction) => ({
    hours: await timedHoursOf(transaction, actor, range),
    decided: await decidedAmong(transaction, actor, events),
  }));
  return events
    .filter((event) => isSuggestible(event, range, hours) && !decided.has(decisionKeyOf(event.calendar, event.id)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

async function suggestedEvent(database: Database, actor: Actor, source: Calendar, day: SuggestionDay, eventId: string) {
  const event = (await suggestedEvents(database, actor, source, day)).find(({ id }) => id === eventId);
  if (!event) throw new CalendarSuggestionNotFound();
  return event;
}

async function decide(transaction: Transaction, actor: Actor, { calendar, id: eventId }: SourcedCalendarEvent, decision: CalendarDecisionKind) {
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

function hourOfSuggestion(event: SourcedCalendarEvent, { projectId, taskId, start, end, note }: SuggestionChange, timeZone: string): HourOfSuggestion {
  const suggestion = suggestionOf(event, timeZone);
  const hour = { projectId, taskId, date: suggestion.date, note: note === undefined ? event.title : note };
  if (start === undefined && end === undefined) {
    return { hour: { ...hour, duration: durationOf(suggestion.minutes) }, origin: { startsAt: event.startsAt, endsAt: event.endsAt } };
  }
  const times = readStartAndEnd(start, end);
  rejectInvalid<keyof SuggestionChange>(times.problems ?? {});
  return {
    hour: { ...hour, start, end },
    origin: { startsAt: momentAt(suggestion.date, times.from!, timeZone), endsAt: momentAt(suggestion.date, times.to!, timeZone) },
  };
}

export async function listCalendarSuggestions(database: Database, actor: Actor, source: Calendar, input: SuggestionDay) {
  const day = validatedDay(input);
  return (await suggestedEvents(database, actor, source, day)).map((event) => suggestionOf(event, day.timeZone));
}

export async function approveCalendarSuggestion(database: Database, actor: Actor, source: Calendar, input: SuggestionApproval) {
  const day = validatedDay(input);
  const event = await suggestedEvent(database, actor, source, day, input.eventId);
  const { hour, origin } = hourOfSuggestion(event, input, day.timeZone);
  return asUser(database, actor, async (transaction) => {
    await decide(transaction, actor, event, "approved");
    return addTimeEntryIn(transaction, actor, hour, origin);
  });
}

export async function ignoreCalendarSuggestion(database: Database, actor: Actor, source: Calendar, input: SuggestionIgnoring) {
  const day = validatedDay(input);
  const event = await suggestedEvent(database, actor, source, day, input.eventId);
  await asUser(database, actor, (transaction) => decide(transaction, actor, event, "ignored"));
}
