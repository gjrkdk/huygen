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
  type Ready,
  type TimeRange,
  type SuggestionChange,
  type SuggestionDay,
} from "../suggestion";
import type { TimeEntry } from "../time-entry";
import { blocksOf, type ActivityBlock } from "./activity-blocks";
import { choiceFor, decidingPlacesOf, destinationFor, isSamePlace, placeChoicesOf, placeKeyOf, rememberPlace, type PlaceChoices, type PlaceKey } from "./activity-choices";
import type { ActivityMoment, ActivityPlace, ActivitySource } from "./activity-source";

export interface ActivitySources {
  activity: ActivitySource;
  calendar: Calendar | null;
}

export const activitySuggestionKinds = ["block"] as const;

export type ActivitySuggestionKind = (typeof activitySuggestionKinds)[number];

export interface SuggestedMoment extends Omit<ActivityMoment, "id" | "at" | "places"> {
  place: string;
  at: string;
  time: string;
}

export interface ActivitySuggestion {
  id: string;
  kind: ActivitySuggestionKind;
  date: string;
  start: string;
  end: string;
  minutes: number;
  startsAt: string;
  endsAt: string;
  note: string | null;
  projectId: string | null;
  taskId: string | null;
  places: ActivityPlace[];
  moments: SuggestedMoment[];
}

export interface ActivitySuggestionIgnoring extends SuggestionDay {
  id: string;
}

export interface NeverSuggesting extends ActivitySuggestionIgnoring {
  place: PlaceKey;
}

export interface ActivitySuggestionApproval extends ActivitySuggestionIgnoring, SuggestionChange {}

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

function idOf(kind: ActivitySuggestionKind, { startsAt, endsAt, moments }: ActivityBlock) {
  return createHash("sha256")
    .update([kind, startsAt.toISOString(), endsAt.toISOString(), ...moments.map(momentKeyOf)].join(" "))
    .digest("hex");
}

function noteOf(moments: ActivityMoment[]) {
  const titles = moments.filter(({ kind }) => kind !== "commit").map(({ title }) => title);
  return [...new Set(titles)].slice(0, titlesInNote).join(", ") || null;
}

function suggestedMomentOf({ source, kind, at, places, title, url, madeWithAgent }: ActivityMoment, timeZone: string): SuggestedMoment {
  return { at: at.toISOString(), time: localTimeOf(at, timeZone), kind, source, place: places[0].name, title, url, madeWithAgent };
}

interface SuggestedBlock {
  block: ActivityBlock;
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

function suggestionOf(block: ActivityBlock, choices: PlaceChoices, timeZone: string): ActivitySuggestion {
  const { startsAt, endsAt, moments } = block;
  const destination = sharedDestinationOf(moments, choices);
  return {
    id: idOf("block", block),
    kind: "block",
    date: localDateOf(startsAt, timeZone),
    start: localTimeOf(startsAt, timeZone),
    end: localTimeOf(endsAt, timeZone),
    minutes: elapsedMinutes(startsAt, endsAt),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    note: noteOf(moments),
    projectId: destination?.projectId ?? null,
    taskId: destination?.taskId ?? null,
    places: distinctPlaces(moments.flatMap((moment) => decidingPlacesOf(moment, choices))),
    moments: moments.map((moment) => suggestedMomentOf(moment, timeZone)),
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

async function suggestedBlocks(database: Database, actor: Actor, { activity, calendar }: ActivitySources, day: SuggestionDay): Promise<SuggestedBlock[]> {
  const asked = rangeOf(day);
  const range = widened(asked);
  const [moments, events] = await Promise.all([activity.momentsOf(actor.userId, range), eventsIn(calendar, actor, range)]);
  const { busy, handled, choices } = await asUser(database, actor, async (transaction) => {
    const hours = await timedHoursOf(transaction, actor, range);
    return {
      busy: [...hours, ...(await eventsStillSuggested(transaction, actor, events, range, hours))],
      handled: await handledAmong(transaction, actor, moments),
      choices: await placeChoicesOf(transaction, actor),
    };
  });
  const suggestible = moments.filter((moment) => choiceFor(moment, choices) !== "never suggested");
  return blocksOf(suggestible, busy, { isHandled: (moment) => handled.has(momentKeyOf(moment)), groupKeyOf: (moment) => groupingKeyOf(moment, choices) })
    .filter((block) => startsWithin(block, asked))
    .map((block) => ({ block, suggestion: suggestionOf(block, choices, day.timeZone), choices }));
}

export async function listActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, input: SuggestionDay) {
  const day = validatedDay(input);
  return (await suggestedBlocks(database, actor, sources, day)).map(({ suggestion }) => suggestion);
}

async function suggestedBlock(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay, id: string) {
  const suggested = (await suggestedBlocks(database, actor, sources, day)).find(({ suggestion }) => suggestion.id === id);
  if (!suggested) throw new ActivitySuggestionNotFound();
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

function hourOfBlock({ block, suggestion }: SuggestedBlock, change: SuggestionChange, timeZone: string) {
  const { startsAt, endsAt } = block;
  return hourOf({ source: "activity", date: suggestion.date, note: suggestion.note, startsAt, endsAt }, change, timeZone);
}

async function approveIn(transaction: Transaction, actor: Actor, { block, suggestion, choices }: SuggestedBlock, { hour, origin }: HourOfSuggestion) {
  await markHandled(transaction, actor, block.moments);
  const entry = await addTimeEntryIn(transaction, actor, hour, origin);
  const approved = { projectId: entry.project.id, taskId: entry.task?.id ?? null };
  const asSuggested = approved.projectId === suggestion.projectId && approved.taskId === suggestion.taskId;
  for (const moment of firstMomentPerPlace(block.moments)) {
    const ownDestination = asSuggested ? destinationFor(moment, choices) : null;
    await rememberPlace(transaction, actor, moment.places[0], ownDestination ?? approved);
  }
  return entry;
}

export async function approveActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionApproval) {
  const day = validatedDay(input);
  const suggested = await suggestedBlock(database, actor, sources, day, input.id);
  const hour = hourOfBlock(suggested, input, day.timeZone);
  return asUser(database, actor, (transaction) => approveIn(transaction, actor, suggested, hour));
}

export async function readyActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay) {
  return (await suggestedBlocks(database, actor, sources, day)).flatMap((suggested) => readyOn(day, suggested));
}

export async function approveReadyActivitySuggestions(transaction: Transaction, actor: Actor, ready: Ready<SuggestedBlock>[], timeZone: string) {
  const entries: TimeEntry[] = [];
  for (const { destination, ...suggested } of ready) {
    entries.push(await approveIn(transaction, actor, suggested, hourOfBlock(suggested, destination, timeZone)));
  }
  return entries;
}

export async function neverSuggestActivityFrom(database: Database, actor: Actor, sources: ActivitySources, input: NeverSuggesting) {
  const day = validatedDay(input);
  const { suggestion } = await suggestedBlock(database, actor, sources, day, input.id);
  const place = suggestion.places.find((candidate) => isSamePlace(candidate, input.place));
  rejectInvalid<keyof NeverSuggesting>({ place: place ? undefined : "Choose a place of this suggestion." });
  await asUser(database, actor, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    await rememberPlace(transaction, actor, place!, "never suggested");
  });
}

export async function ignoreActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionIgnoring) {
  const day = validatedDay(input);
  const { block } = await suggestedBlock(database, actor, sources, day, input.id);
  await asUser(database, actor, (transaction) => markHandled(transaction, actor, block.moments));
}

export async function forgetHandledMomentsOf(transaction: Transaction, userId: string) {
  await transaction.delete(handledMoments).where(eq(handledMoments.userId, userId));
}
