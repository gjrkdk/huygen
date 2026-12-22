import { createHash } from "node:crypto";
import { and, eq, handledMoments, inArray, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { rejectInvalid } from "../../invalid-input";
import { addTimeEntryIn } from "../add-time-entry";
import { NoCalendarConnected, type Calendar, type SourcedCalendarEvent } from "../calendar/calendar";
import { eventsStillSuggested } from "../calendar/calendar-suggestions";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { elapsedMinutes } from "../duration";
import {
  asUser,
  hourOf,
  readyOn,
  rangeOf,
  startsWithin,
  timedHoursOf,
  validatedDay,
  type Destination,
  type HourOfSuggestion,
  type QuestionAnswer,
  type Ready,
  type TimeRange,
  type SuggestionDay,
  type TimeSpan,
} from "../suggestion";
import type { TimeEntry } from "../time-entry";
import { blocksAndQuestionsOf, type ActivityGroup } from "./activity-blocks";
import { choiceFor, decidingPlacesOf, destinationFor, isSamePlace, placeChoicesOf, placeKeyOf, rememberPlace, type PlaceChoices, type PlaceKey } from "./activity-choices";
import { ActivityUnavailable, type ActivityMoment, type ActivityPlace, type ActivityProvider, type ActivitySource } from "./activity-source";

export interface ActivitySources {
  activity: ActivitySource;
  calendar: Calendar | null;
}

export interface SuggestedMoment extends Omit<ActivityMoment, "id" | "at" | "places"> {
  place: string;
  at: string;
  time: string;
}

interface SuggestedFromMoments {
  id: string;
  date: string;
  note: string | null;
  projectId: string | null;
  taskId: string | null;
  places: ActivityPlace[];
  moments: SuggestedMoment[];
}

interface BlockSuggestion extends SuggestedFromMoments {
  kind: "block";
  start: string;
  end: string;
  minutes: number;
  startsAt: string;
  endsAt: string;
}

interface MomentQuestionSuggestion extends SuggestedFromMoments {
  kind: "moment_question";
}

export type ActivitySuggestion = BlockSuggestion | MomentQuestionSuggestion;

export interface ActivitySuggestions {
  suggestions: ActivitySuggestion[];
  unavailableSources: ActivityProvider[];
}

export interface ActivitySuggestionIgnoring extends SuggestionDay {
  id: string;
}

export interface NeverSuggesting extends ActivitySuggestionIgnoring {
  place: PlaceKey;
}

export interface ActivitySuggestionApproval extends ActivitySuggestionIgnoring, QuestionAnswer {}

export class ActivitySuggestionNotFound extends Error {
  constructor() {
    super("This is no longer a suggestion. Your activity, hours or calendar may have changed, or it was approved or ignored already.");
  }
}

export const readAroundTheDays = 6 * 60 * 60 * 1000;

const titlesInNote = 2;

function widened({ from, to }: TimeRange): TimeRange {
  return { from: new Date(from.getTime() - readAroundTheDays), to: new Date(to.getTime() + readAroundTheDays) };
}

function momentKeyOf({ source, id }: ActivityMoment) {
  return createHash("sha256").update(`${source} ${id}`).digest("hex");
}

function idOf(group: ActivityGroup) {
  const times = group.kind === "block" ? [group.startsAt.toISOString(), group.endsAt.toISOString()] : [];
  return createHash("sha256")
    .update([group.kind, ...times, ...group.moments.map(momentKeyOf)].join(" "))
    .digest("hex");
}

function spanOf(group: ActivityGroup): TimeSpan {
  return group.kind === "block" ? group : { startsAt: group.moments[0]!.at, endsAt: group.moments.at(-1)!.at };
}

function noteOf(moments: ActivityMoment[]) {
  const titles = moments.filter(({ kind }) => kind !== "commit").map(({ title }) => title);
  return [...new Set(titles)].slice(0, titlesInNote).join(", ") || null;
}

function suggestedMomentOf({ source, kind, at, places, title, url, madeWithAgent }: ActivityMoment, timeZone: string): SuggestedMoment {
  return { at: at.toISOString(), time: localTimeOf(at, timeZone), kind, source, place: places[0].name, title, url, madeWithAgent };
}

interface FoundGroups {
  groups: SuggestedGroup[];
  unavailableSources: ActivityProvider[];
}

interface SuggestedGroup {
  group: ActivityGroup;
  suggestion: ActivitySuggestion;
  choices: PlaceChoices;
}

function firstMomentPerPlace(moments: ActivityMoment[]) {
  const first = new Map<string, ActivityMoment>();
  for (const moment of moments) {
    const key = placeKeyOf(moment.places[0]);
    if (!first.has(key)) first.set(key, moment);
  }
  return [...first.values()];
}

function distinctPlaces(places: ActivityPlace[]) {
  return [...new Map(places.map((place) => [placeKeyOf(place), place])).values()];
}

function groupingKeyOf(moment: ActivityMoment, choices: PlaceChoices) {
  return destinationFor(moment, choices)?.projectId ?? placeKeyOf(moment.places[0]);
}

function sharedDestinationOf(moments: ActivityMoment[], choices: PlaceChoices): Destination | null {
  const [first, ...others] = moments.map((moment) => destinationFor(moment, choices));
  if (!first) return null;
  return { projectId: first.projectId, taskId: others.every((other) => other?.taskId === first.taskId) ? first.taskId : null };
}

function suggestionOf(group: ActivityGroup, choices: PlaceChoices, timeZone: string): ActivitySuggestion {
  const { moments } = group;
  const { startsAt, endsAt } = spanOf(group);
  const destination = sharedDestinationOf(moments, choices);
  const suggestion = {
    id: idOf(group),
    date: localDateOf(startsAt, timeZone),
    note: noteOf(moments),
    projectId: destination?.projectId ?? null,
    taskId: destination?.taskId ?? null,
    places: distinctPlaces(moments.flatMap((moment) => decidingPlacesOf(moment, choices))),
    moments: moments.map((moment) => suggestedMomentOf(moment, timeZone)),
  };
  if (group.kind === "moment_question") return { ...suggestion, kind: group.kind };
  return {
    ...suggestion,
    kind: group.kind,
    start: localTimeOf(startsAt, timeZone),
    end: localTimeOf(endsAt, timeZone),
    minutes: elapsedMinutes(startsAt, endsAt),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

async function eventsIn(calendar: Calendar | null, actor: Actor, range: TimeRange): Promise<SourcedCalendarEvent[]> {
  if (!calendar) return [];
  return calendar.eventsOf(actor.userId, range).catch((error: unknown) => {
    if (error instanceof NoCalendarConnected) return [];
    throw error;
  });
}

async function handledAmong(transaction: Transaction, actor: Actor, moments: ActivityMoment[]) {
  if (moments.length === 0) return new Set<string>();
  const handled = await transaction
    .select({ momentKey: handledMoments.momentKey })
    .from(handledMoments)
    .where(and(eq(handledMoments.userId, actor.userId), inArray(handledMoments.momentKey, moments.map(momentKeyOf))));
  return new Set(handled.map(({ momentKey }) => momentKey));
}

async function suggestedGroups(database: Database, actor: Actor, { activity, calendar }: ActivitySources, day: SuggestionDay): Promise<FoundGroups> {
  const asked = rangeOf(day);
  const range = widened(asked);
  const [{ moments, unavailableSources }, events] = await Promise.all([activity.momentsOf(actor.userId, range), eventsIn(calendar, actor, range)]);
  const { busy, handled, choices } = await asUser(database, actor, async (transaction) => {
    const hours = await timedHoursOf(transaction, actor, range);
    return {
      busy: [...hours, ...(await eventsStillSuggested(transaction, actor, events, range, hours))],
      handled: await handledAmong(transaction, actor, moments),
      choices: await placeChoicesOf(transaction, actor),
    };
  });
  const suggestible = moments.filter((moment) => choiceFor(moment, choices) !== "never suggested");
  const groups = blocksAndQuestionsOf(suggestible, busy, { isHandled: (moment) => handled.has(momentKeyOf(moment)), groupKeyOf: (moment) => groupingKeyOf(moment, choices) })
    .filter((group) => startsWithin(spanOf(group), asked))
    .map((group) => ({ group, suggestion: suggestionOf(group, choices, day.timeZone), choices }));
  return { groups, unavailableSources };
}

export async function listActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, input: SuggestionDay): Promise<ActivitySuggestions> {
  const day = validatedDay(input);
  const { groups, unavailableSources } = await suggestedGroups(database, actor, sources, day);
  return { suggestions: groups.map(({ suggestion }) => suggestion), unavailableSources };
}

async function suggestedGroup(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay, id: string) {
  const { groups, unavailableSources } = await suggestedGroups(database, actor, sources, day);
  const suggested = groups.find(({ suggestion }) => suggestion.id === id);
  if (!suggested) throw unavailableSources.length > 0 ? new ActivityUnavailable() : new ActivitySuggestionNotFound();
  return suggested;
}

async function markHandled(transaction: Transaction, actor: Actor, moments: ActivityMoment[]) {
  await refuseWhileReadOnly(transaction, actor);
  const marked = await transaction
    .insert(handledMoments)
    .values(moments.map((moment) => ({ userId: actor.userId, momentKey: momentKeyOf(moment) })))
    .onConflictDoNothing()
    .returning({ momentKey: handledMoments.momentKey });
  if (marked.length < moments.length) throw new ActivitySuggestionNotFound();
}

function hourOfGroup({ group, suggestion: { date, note } }: SuggestedGroup, answer: QuestionAnswer, timeZone: string) {
  const isBlock = group.kind === "block";
  rejectInvalid<keyof QuestionAnswer>({
    duration: isBlock && answer.duration !== undefined ? "This suggestion has times. Give a start and an end to change them." : undefined,
  });
  const { startsAt, endsAt } = isBlock ? group : { startsAt: null, endsAt: null };
  return hourOf({ source: "activity", date, note, startsAt, endsAt }, answer, timeZone);
}

async function approveIn(transaction: Transaction, actor: Actor, { group, suggestion, choices }: SuggestedGroup, { hour, origin }: HourOfSuggestion) {
  await markHandled(transaction, actor, group.moments);
  const entry = await addTimeEntryIn(transaction, actor, hour, origin);
  const approved = { projectId: entry.project.id, taskId: entry.task?.id ?? null };
  const asSuggested = approved.projectId === suggestion.projectId && approved.taskId === suggestion.taskId;
  for (const moment of firstMomentPerPlace(group.moments)) {
    const ownDestination = asSuggested ? destinationFor(moment, choices) : null;
    await rememberPlace(transaction, actor, moment.places[0], ownDestination ?? approved);
  }
  return entry;
}

export async function approveActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionApproval) {
  const day = validatedDay(input);
  const suggested = await suggestedGroup(database, actor, sources, day, input.id);
  const hour = hourOfGroup(suggested, input, day.timeZone);
  return asUser(database, actor, (transaction) => approveIn(transaction, actor, suggested, hour));
}

export async function readyActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay) {
  const { groups } = await suggestedGroups(database, actor, sources, day);
  return groups.filter(({ group }) => group.kind === "block").flatMap((suggested) => readyOn(day, suggested));
}

export async function approveReadyActivitySuggestions(transaction: Transaction, actor: Actor, ready: Ready<SuggestedGroup>[], timeZone: string) {
  const entries: TimeEntry[] = [];
  for (const { destination, ...suggested } of ready) {
    entries.push(await approveIn(transaction, actor, suggested, hourOfGroup(suggested, destination, timeZone)));
  }
  return entries;
}

export async function neverSuggestActivityFrom(database: Database, actor: Actor, sources: ActivitySources, input: NeverSuggesting) {
  const day = validatedDay(input);
  const { suggestion } = await suggestedGroup(database, actor, sources, day, input.id);
  const place = suggestion.places.find((candidate) => isSamePlace(candidate, input.place));
  rejectInvalid<keyof NeverSuggesting>({ place: place ? undefined : "Choose a place of this suggestion." });
  await asUser(database, actor, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    await rememberPlace(transaction, actor, place!, "never suggested");
  });
}

export async function ignoreActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionIgnoring) {
  const day = validatedDay(input);
  const { group } = await suggestedGroup(database, actor, sources, day, input.id);
  await asUser(database, actor, (transaction) => markHandled(transaction, actor, group.moments));
}

export async function forgetHandledMomentsOf(transaction: Transaction, userId: string) {
  await transaction.delete(handledMoments).where(eq(handledMoments.userId, userId));
}
