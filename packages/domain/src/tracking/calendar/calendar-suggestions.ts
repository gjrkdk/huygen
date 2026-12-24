import { createHash } from "node:crypto";
import {
  and,
  calendarChoices,
  calendarDecisions,
  eq,
  inArray,
  or,
  projectTasks,
  sql,
  tasks,
  type CalendarChoiceKind,
  type CalendarDecisionKind,
  type Database,
  type EventCalendar,
  type Transaction,
} from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { isTaskOnProject, isUnarchivedTask } from "../available-task";
import { addTimeEntryIn } from "../add-time-entry";
import { asUserRemembering } from "../choices-lock";
import { elapsedMinutes } from "../duration";
import {
  asUser,
  hourOf,
  longestSuggestion,
  overlapsAny,
  readyOn,
  rangeOf,
  startsWithin,
  timedHoursOf,
  validatedDay,
  type Destination,
  type HourOfSuggestion,
  type Ready,
  type TimeRange,
  type SuggestedHour,
  type SuggestionChange,
  type SuggestionDay,
  type TimeSpan,
} from "../suggestion";
import type { TimeEntry } from "../time-entry";
import type { Calendar, CalendarEvent, SourcedCalendarEvent } from "./calendar";
import { localDateOf, localTimeOf } from "./local-time";

export interface CalendarSuggestion {
  eventId: string;
  calendar: EventCalendar;
  calendarName: string | null;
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

function isSuggestible(event: CalendarEvent, range: TimeRange, hours: TimeSpan[]) {
  return (
    startsWithin(event, range) &&
    !event.allDay &&
    !event.declined &&
    !event.free &&
    event.endsAt.getTime() - event.startsAt.getTime() <= longestSuggestion &&
    !overlapsAny(event, hours)
  );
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
    .leftJoin(projectTasks, isTaskOnProject(calendarChoices))
    .leftJoin(tasks, isUnarchivedTask)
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
    calendarName: event.calendarName,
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

function decisionKeyOf(calendar: EventCalendar, eventId: string) {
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

async function eventsStillSuggested(transaction: Transaction, actor: Actor, events: SourcedCalendarEvent[], range: TimeRange, hours: TimeSpan[]) {
  const decided = await decidedAmong(transaction, actor, events);
  return events
    .filter((event) => isSuggestible(event, range, hours) && !decided.has(decisionKeyOf(event.calendar, event.id)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export async function suggestedEventsWithDestinations(transaction: Transaction, actor: Actor, events: SourcedCalendarEvent[], range: TimeRange, hours: TimeSpan[]) {
  const suggested = await eventsStillSuggested(transaction, actor, events, range, hours);
  const choices = await choicesAmong(transaction, actor, suggested);
  return suggested.map((event) => ({ event, destination: destinationOf(event, choices) }));
}

async function suggestedEvents(database: Database, actor: Actor, source: Calendar, day: SuggestionDay): Promise<SuggestedEvent[]> {
  const range = rangeOf(day);
  const events = await source.eventsOf(actor.userId, range);
  return asUser(database, actor, async (transaction) => {
    const suggested = await suggestedEventsWithDestinations(transaction, actor, events, range, await timedHoursOf(transaction, actor, range));
    return suggested.map(({ event, destination }) => ({ event, suggestion: suggestionOf(event, day.timeZone, destination) }));
  });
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

function suggestedHourOf({ event, suggestion }: SuggestedEvent): SuggestedHour {
  return { source: "calendar", date: suggestion.date, note: event.title, startsAt: event.startsAt, endsAt: event.endsAt };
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
  const hour = hourOf(suggestedHourOf(suggested), input, day.timeZone);
  return asUserRemembering(database, actor, (transaction) => approveIn(transaction, actor, suggested.event, hour));
}

export async function readyCalendarSuggestions(database: Database, actor: Actor, source: Calendar, day: SuggestionDay) {
  return (await suggestedEvents(database, actor, source, day)).flatMap((suggested) => readyOn(day, suggested));
}

export async function approveReadyCalendarSuggestions(transaction: Transaction, actor: Actor, ready: Ready<SuggestedEvent>[], timeZone: string) {
  const entries: TimeEntry[] = [];
  const approved: TimeSpan[] = [];
  for (const { destination, ...suggested } of ready) {
    if (overlapsAny(suggested.event, approved)) continue;
    entries.push(await approveIn(transaction, actor, suggested.event, hourOf(suggestedHourOf(suggested), destination, timeZone)));
    approved.push(suggested.event);
  }
  return entries;
}

export async function approveAllCalendarSuggestions(database: Database, actor: Actor, source: Calendar, input: SuggestionDay) {
  const day = validatedDay(input);
  const ready = await readyCalendarSuggestions(database, actor, source, day);
  return asUserRemembering(database, actor, (transaction) => approveReadyCalendarSuggestions(transaction, actor, ready, day.timeZone));
}

export async function ignoreCalendarSuggestion(database: Database, actor: Actor, source: Calendar, input: SuggestionIgnoring) {
  const day = validatedDay(input);
  const { event } = await suggestedEvent(database, actor, source, day, input.eventId);
  await asUser(database, actor, (transaction) => decide(transaction, actor, event, "ignored"));
}

export async function forgetCalendarDecisionsOf(transaction: Transaction, userId: string) {
  await transaction.delete(calendarDecisions).where(eq(calendarDecisions.userId, userId));
}

export async function forgetCalendarChoicesOf(transaction: Transaction, { workspaceId, userId }: Pick<Actor, "workspaceId" | "userId">) {
  await transaction.delete(calendarChoices).where(and(eq(calendarChoices.workspaceId, workspaceId), eq(calendarChoices.userId, userId)));
}
