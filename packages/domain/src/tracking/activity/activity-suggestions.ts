import { createHash } from "node:crypto";
import { and, eq, handledMoments, inArray, sql, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { rejectInvalid } from "../../invalid-input";
import { sessionStretchesEndingFrom } from "../agent/agent-sessions";
import { typedPromptsOf } from "../agent/prompts";
import { addTimeEntryIn } from "../add-time-entry";
import { asUserRemembering } from "../choices-lock";
import { NoCalendarConnected, type Calendar, type SourcedCalendarEvent } from "../calendar/calendar";
import { suggestedEventsWithDestinations } from "../calendar/calendar-suggestions";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { elapsedMinutes, wholeMinuteOf } from "../duration";
import {
  asUser,
  hourOf,
  overlapsAny,
  readyOn,
  rangeOf,
  sharedDestinationOf,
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
import { blocksAndQuestionsOf, inOrder, type ActivityGroup } from "./activity-blocks";
import { gapsBetween, isPartOfHourOn, type Gap, type WorkItem } from "./activity-gaps";
import { choiceFor, decidingPlacesOf, destinationFor, isSamePlace, placeChoicesOf, placeKeyOf, rememberPlace, type PlaceChoices, type PlaceKey } from "./activity-choices";
import { ActivityUnavailable, NoActivitySourceConnected, type ActivityMoment, type ActivityPlace, type ActivityProvider, type ActivitySource, type FoundActivity } from "./activity-source";
import { gapKeyOf, ignoredGapsIn, rememberIgnoredGap } from "./ignored-gaps";
import { earliestEndCovering, perSessionAndDay, splitBySessions, type SessionMoment } from "./session-moments";

export interface ActivitySources {
  activity: ActivitySource | null;
  calendar: Calendar | null;
}

export interface SuggestedMoment extends Omit<ActivityMoment, "id" | "at" | "places" | "agent"> {
  agent: string | null;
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

interface SuggestedTimes {
  start: string;
  end: string;
  minutes: number;
  startsAt: string;
  endsAt: string;
}

interface BlockSuggestion extends SuggestedFromMoments, SuggestedTimes {
  kind: "block";
}

interface MomentQuestionSuggestion extends SuggestedFromMoments {
  kind: "moment_question";
}

interface GapQuestionSuggestion extends SuggestedTimes {
  id: string;
  kind: "gap_question";
  date: string;
  projectId: string;
  taskId: string | null;
}

export type ActivitySuggestion = BlockSuggestion | MomentQuestionSuggestion | GapQuestionSuggestion;

export interface SessionMoments {
  sessionId: string;
  date: string;
  moments: SuggestedMoment[];
}

export interface ActivitySuggestions {
  suggestions: ActivitySuggestion[];
  sessionMoments: SessionMoments[];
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

function idOf(kind: ActivitySuggestion["kind"], times: TimeSpan | null, moments: ActivityMoment[]) {
  const startAndEnd = times ? [times.startsAt.toISOString(), times.endsAt.toISOString()] : [];
  return createHash("sha256")
    .update([kind, ...startAndEnd, ...moments.map(momentKeyOf)].join(" "))
    .digest("hex");
}

function spanOf(group: ActivityGroup): TimeSpan {
  return group.kind === "block" ? group : { startsAt: group.moments[0]!.at, endsAt: group.moments.at(-1)!.at };
}

function noteOf(moments: ActivityMoment[]) {
  const onIssuesAndPullRequests = moments.filter(({ kind }) => kind !== "commit" && kind !== "prompt");
  const promptsOnly = moments.every(({ kind }) => kind === "prompt");
  const titles = (promptsOnly ? moments : onIssuesAndPullRequests).flatMap(({ title }) => title ?? []);
  return [...new Set(titles)].slice(0, titlesInNote).join(", ") || null;
}

function suggestedMomentOf({ source, agent, kind, at, places, title, url, madeWithAgent }: ActivityMoment, timeZone: string): SuggestedMoment {
  return { at: at.toISOString(), time: localTimeOf(at, timeZone), kind, source, agent: agent ?? null, place: places[0].name, title, url, madeWithAgent };
}

interface SuggestedGroup {
  group: ActivityGroup;
  suggestion: BlockSuggestion | MomentQuestionSuggestion;
  choices: PlaceChoices;
}

interface SuggestedGap {
  gap: Gap;
  suggestion: GapQuestionSuggestion;
}

interface FoundSuggestions {
  suggested: (SuggestedGroup | SuggestedGap)[];
  sessionMoments: SessionMoments[];
  unavailableSources: ActivityProvider[];
}

function isGap(suggested: SuggestedGroup | SuggestedGap): suggested is SuggestedGap {
  return "gap" in suggested;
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

function destinationOfGroup({ moments }: ActivityGroup, choices: PlaceChoices) {
  return sharedDestinationOf(moments.map((moment) => destinationFor(moment, choices)));
}

function timesOf({ startsAt, endsAt }: TimeSpan, timeZone: string): SuggestedTimes {
  return {
    start: localTimeOf(startsAt, timeZone),
    end: localTimeOf(endsAt, timeZone),
    minutes: elapsedMinutes(startsAt, endsAt),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

function gapSuggestionOf(gap: Gap, timeZone: string): GapQuestionSuggestion {
  return { id: idOf("gap_question", gap, []), kind: "gap_question", date: localDateOf(gap.startsAt, timeZone), ...timesOf(gap, timeZone), ...gap.destination };
}

function isAtPlaceOf(one: ActivityMoment, moments: ActivityMoment[]) {
  return moments.some((moment) => isSamePlace(moment.places[0], one.places[0]));
}

function isWithin({ at }: ActivityMoment, { startsAt, endsAt }: TimeSpan) {
  return startsAt <= at && at <= endsAt;
}

function evidenceOf(group: ActivityGroup, commitsWithAgent: ActivityMoment[]) {
  if (group.kind === "moment_question") return group.moments;
  const alongside = commitsWithAgent.filter((moment) => isWithin(moment, group) && isAtPlaceOf(moment, group.moments));
  return [...group.moments, ...alongside].sort(inOrder);
}

function suggestionOf(group: ActivityGroup, commitsWithAgent: ActivityMoment[], choices: PlaceChoices, timeZone: string): SuggestedGroup["suggestion"] {
  const { moments } = group;
  const destination = destinationOfGroup(group, choices);
  const suggestion = {
    id: idOf(group.kind, group.kind === "block" ? group : null, moments),
    date: localDateOf(spanOf(group).startsAt, timeZone),
    note: noteOf(moments),
    projectId: destination?.projectId ?? null,
    taskId: destination?.taskId ?? null,
    places: distinctPlaces(moments.flatMap((moment) => decidingPlacesOf(moment, choices))),
    moments: evidenceOf(group, commitsWithAgent).map((moment) => suggestedMomentOf(moment, timeZone)),
  };
  if (group.kind === "moment_question") return { ...suggestion, kind: group.kind };
  return { ...suggestion, kind: group.kind, ...timesOf(group, timeZone) };
}

function listedSessionMoments(sessionMoments: SessionMoment[], timeZone: string): SessionMoments[] {
  return perSessionAndDay(sessionMoments, (moment) => localDateOf(moment, timeZone)).map(({ moments, ...sessionOnDay }) => ({
    ...sessionOnDay,
    moments: moments.map((moment) => suggestedMomentOf(moment, timeZone)),
  }));
}

async function eventsIn(calendar: Calendar | null, actor: Actor, range: TimeRange): Promise<SourcedCalendarEvent[]> {
  if (!calendar) return [];
  return calendar.eventsOf(actor.userId, range).catch((error: unknown) => {
    if (error instanceof NoCalendarConnected) return [];
    throw error;
  });
}

function nullWithoutActivitySource(error: unknown) {
  if (error instanceof NoActivitySourceConnected) return null;
  throw error;
}

async function promptsAndMomentsOf(database: Database, { userId }: Actor, activity: ActivitySource | null, range: TimeRange, rangeToKeep: TimeRange): Promise<FoundActivity> {
  const [prompts, found] = await Promise.all([
    typedPromptsOf(database, userId, range),
    activity && activity.momentsOf(userId, range, rangeToKeep).catch(nullWithoutActivitySource),
  ]);
  if (!prompts && !found) throw new NoActivitySourceConnected();
  return { moments: [...(prompts ?? []), ...(found?.moments ?? [])], unavailableSources: found?.unavailableSources ?? [] };
}

async function handledAmong(transaction: Transaction, actor: Actor, moments: ActivityMoment[]) {
  if (moments.length === 0) return new Set<string>();
  const handled = await transaction
    .select({ momentKey: handledMoments.momentKey })
    .from(handledMoments)
    .where(and(eq(handledMoments.userId, actor.userId), inArray(handledMoments.momentKey, moments.map(momentKeyOf))));
  return new Set(handled.map(({ momentKey }) => momentKey));
}

function isCoveredToTheMinute({ at }: ActivityMoment, hours: TimeSpan[]) {
  return hours.some(({ startsAt, endsAt }) => startsAt <= at && wholeMinuteOf(at) <= endsAt);
}

function isAnsweredByHours({ kind, moments }: ActivityGroup, hours: TimeSpan[]) {
  return kind === "moment_question" && moments.every((moment) => isCoveredToTheMinute(moment, hours));
}

function itemOfSpan({ startsAt, endsAt }: TimeSpan, destination: Destination | null): WorkItem {
  return { startsAt, endsAt, workedFrom: startsAt, workedUntil: endsAt, hasLength: true, destination };
}

function itemOfMoments(moments: ActivityMoment[], destination: Destination | null): WorkItem {
  const [startsAt, endsAt] = [moments[0]!.at, moments.at(-1)!.at];
  return { startsAt, endsAt, workedFrom: startsAt, workedUntil: endsAt, hasLength: false, destination };
}

function itemOfGroup(group: ActivityGroup, choices: PlaceChoices): WorkItem {
  const item = itemOfMoments(group.moments, destinationOfGroup(group, choices));
  return group.kind === "block" ? { ...item, startsAt: group.startsAt, endsAt: group.endsAt, hasLength: true } : item;
}

function earliestOf(suggested: SuggestedGroup | SuggestedGap) {
  return wholeMinuteOf(isGap(suggested) ? suggested.gap.startsAt : suggested.group.moments[0]!.at).getTime();
}

async function suggestedActivity(database: Database, actor: Actor, { activity, calendar }: ActivitySources, day: SuggestionDay, daysOfMoments = rangeOf(day)) {
  const asked = rangeOf(day);
  const range = widened(asked);
  const rangeOfMoments = widened(daysOfMoments);
  const [{ moments: found, unavailableSources }, events, sessions] = await Promise.all([
    promptsAndMomentsOf(database, actor, activity, rangeOfMoments, range),
    eventsIn(calendar, actor, range),
    sessionStretchesEndingFrom(database, actor, earliestEndCovering(rangeOfMoments.from)),
  ]);
  const { sessionMoments, others } = splitBySessions([...found].sort(inOrder), sessions);
  const moments = others.filter(({ madeWithAgent }) => !madeWithAgent);
  const commitsWithAgent = others.filter(({ madeWithAgent }) => madeWithAgent);
  const { hours, suggestedEvents, handled, ignored, choices } = await asUser(database, actor, async (transaction) => {
    const hours = await timedHoursOf(transaction, actor, range);
    return {
      hours,
      suggestedEvents: await suggestedEventsWithDestinations(transaction, actor, events, range, hours),
      handled: await handledAmong(transaction, actor, moments),
      ignored: await ignoredGapsIn(transaction, actor, range),
      choices: await placeChoicesOf(transaction, actor),
    };
  });
  const isSuggestible = (moment: ActivityMoment) => choiceFor(moment, choices) !== "never suggested";
  const suggestible = moments.filter(isSuggestible);
  const busy = [...hours, ...suggestedEvents.map(({ event }) => event)];
  const isHandled = (moment: ActivityMoment) => handled.has(momentKeyOf(moment));
  const groups = blocksAndQuestionsOf(suggestible, busy, {
    isHandled,
    groupKeyOf: (moment) => groupingKeyOf(moment, choices),
  }).filter((group) => !isAnsweredByHours(group, hours));
  const work = [
    ...hours.map((hour) => itemOfSpan(hour, hour.destination)),
    ...suggestedEvents.map(({ event, destination }) => itemOfSpan(event, destination)),
    ...groups.map((group) => itemOfGroup(group, choices)),
  ];
  const belongsToHour = (moment: ActivityMoment) =>
    hours.some((hour) => isWithin(moment, hour)) || isPartOfHourOn(destinationFor(moment, choices)?.projectId, moment.at, hours, work);
  const handledApartFromHours = moments.filter((moment) => isHandled(moment) && !belongsToHour(moment));
  const items = [...work, ...handledApartFromHours.map((moment) => itemOfMoments([moment], null))];
  const allWorkIsKnown = unavailableSources.length === 0;
  const gaps = allWorkIsKnown ? gapsBetween(items, (moment) => localDateOf(moment, day.timeZone)).filter((gap) => !ignored.has(gapKeyOf(gap))) : [];
  return {
    groups: groups
      .filter((group) => startsWithin(spanOf(group), asked))
      .map((group): SuggestedGroup => ({ group, suggestion: suggestionOf(group, commitsWithAgent, choices, day.timeZone), choices })),
    gaps: gaps.filter((gap) => startsWithin(gap, asked)).map((gap): SuggestedGap => ({ gap, suggestion: gapSuggestionOf(gap, day.timeZone) })),
    sessionMoments: listedSessionMoments(
      sessionMoments.filter(({ moment, stretch }) => isSuggestible(moment) && startsWithin(stretch, asked)),
      day.timeZone,
    ),
    unavailableSources,
  };
}

async function suggestedInOrder(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay): Promise<FoundSuggestions> {
  const { groups, gaps, ...found } = await suggestedActivity(database, actor, sources, day);
  return { suggested: [...groups, ...gaps].sort((one, other) => earliestOf(one) - earliestOf(other)), ...found };
}

export async function listActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, input: SuggestionDay): Promise<ActivitySuggestions> {
  const day = validatedDay(input);
  const { suggested, ...found } = await suggestedInOrder(database, actor, sources, day);
  return { suggestions: suggested.map(({ suggestion }) => suggestion), ...found };
}

async function suggestedWithId(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay, id: string) {
  const { suggested, unavailableSources } = await suggestedInOrder(database, actor, sources, day);
  const withId = suggested.find(({ suggestion }) => suggestion.id === id);
  if (!withId) throw unavailableSources.length > 0 ? new ActivityUnavailable() : new ActivitySuggestionNotFound();
  return withId;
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

function refuseDuration({ duration }: QuestionAnswer) {
  rejectInvalid<keyof QuestionAnswer>({
    duration: duration === undefined ? undefined : "This suggestion has times. Give a start and an end to change them.",
  });
}

function withSecondsOfUnchangedTimes(answered: Pick<HourOfSuggestion["origin"], "startsAt" | "endsAt">, { start, end }: QuestionAnswer, { gap, suggestion }: SuggestedGap) {
  return {
    startsAt: start === suggestion.start ? gap.startsAt : answered.startsAt,
    endsAt: end === suggestion.end ? gap.endsAt : answered.endsAt,
  };
}

function hourOfGap({ gap, suggestion }: SuggestedGap, answer: QuestionAnswer, timeZone: string): HourOfSuggestion {
  refuseDuration(answer);
  const { hour, origin } = hourOf({ source: "channel", date: suggestion.date, note: null, startsAt: gap.startsAt, endsAt: gap.endsAt }, answer, timeZone);
  return { hour, origin: { ...origin, ...withSecondsOfUnchangedTimes(origin, answer, { gap, suggestion }) } };
}

function hourOfGroup({ group, suggestion: { date, note } }: SuggestedGroup, answer: QuestionAnswer, timeZone: string) {
  const isBlock = group.kind === "block";
  if (isBlock) refuseDuration(answer);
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

async function approveGapIn(transaction: Transaction, actor: Actor, { gap }: SuggestedGap, { hour, origin }: HourOfSuggestion) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${`gap-questions:${actor.userId}`}))`);
  const hours = await timedHoursOf(transaction, actor, { from: gap.startsAt, to: gap.endsAt });
  if (overlapsAny(gap, hours)) throw new ActivitySuggestionNotFound();
  return addTimeEntryIn(transaction, actor, hour, origin);
}

export async function approveActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionApproval) {
  const day = validatedDay(input);
  const suggested = await suggestedWithId(database, actor, sources, day, input.id);
  if (isGap(suggested)) {
    const hour = hourOfGap(suggested, input, day.timeZone);
    return asUser(database, actor, (transaction) => approveGapIn(transaction, actor, suggested, hour));
  }
  const hour = hourOfGroup(suggested, input, day.timeZone);
  return asUserRemembering(database, actor, (transaction) => approveIn(transaction, actor, suggested, hour));
}

export async function readyActivitySuggestions(database: Database, actor: Actor, sources: ActivitySources, day: SuggestionDay) {
  const onlyThatDay = rangeOf(day, 0);
  const { groups } = await suggestedActivity(database, actor, sources, day, onlyThatDay);
  const blocks = groups.filter(({ group }) => group.kind === "block");
  return blocks.flatMap((suggested) => readyOn(day, suggested));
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
  const suggested = await suggestedWithId(database, actor, sources, day, input.id);
  const places = isGap(suggested) ? [] : suggested.suggestion.places;
  const place = places.find((candidate) => isSamePlace(candidate, input.place));
  rejectInvalid<keyof NeverSuggesting>({ place: place ? undefined : "Choose a place of this suggestion." });
  await asUserRemembering(database, actor, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    await rememberPlace(transaction, actor, place!, "never suggested");
  });
}

export async function ignoreActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionIgnoring) {
  const day = validatedDay(input);
  const suggested = await suggestedWithId(database, actor, sources, day, input.id);
  await asUser(database, actor, async (transaction) => {
    if (!isGap(suggested)) return markHandled(transaction, actor, suggested.group.moments);
    if (!(await rememberIgnoredGap(transaction, actor, suggested.gap))) throw new ActivitySuggestionNotFound();
  });
}

export async function forgetHandledMomentsOf(transaction: Transaction, userId: string) {
  await transaction.delete(handledMoments).where(eq(handledMoments.userId, userId));
}
