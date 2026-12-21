import { createHash } from "node:crypto";
import { and, eq, handledMoments, inArray, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { addTimeEntryIn } from "../add-time-entry";
import { NoCalendarConnected, type Calendar, type SourcedCalendarEvent } from "../calendar/calendar";
import { eventsStillSuggested } from "../calendar/calendar-suggestions";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { elapsedMinutes } from "../duration";
import {
  asUser,
  hourOf,
  rangeOf,
  startsWithin,
  timedHoursOf,
  validatedDay,
  type TimeRange,
  type SuggestionChange,
  type SuggestionDay,
} from "../suggestion";
import { blocksOf, type ActivityBlock } from "./activity-blocks";
import type { ActivityMoment, ActivitySource } from "./activity-source";

export interface ActivitySources {
  activity: ActivitySource;
  calendar: Calendar | null;
}

export const activitySuggestionKinds = ["block"] as const;

export type ActivitySuggestionKind = (typeof activitySuggestionKinds)[number];

export interface SuggestedMoment extends Omit<ActivityMoment, "id" | "at"> {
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
  moments: SuggestedMoment[];
}

export interface ActivitySuggestionIgnoring extends SuggestionDay {
  id: string;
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

function suggestedMomentOf({ source, kind, at, place, title, url, madeWithAgent }: ActivityMoment, timeZone: string): SuggestedMoment {
  return { at: at.toISOString(), time: localTimeOf(at, timeZone), kind, source, place, title, url, madeWithAgent };
}

function suggestionOf(block: ActivityBlock, timeZone: string): ActivitySuggestion {
  const { startsAt, endsAt, moments } = block;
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

async function suggestedBlocks(database: Database, actor: Actor, { activity, calendar }: ActivitySources, day: SuggestionDay) {
  const asked = rangeOf(day);
  const range = widened(asked);
  const [moments, events] = await Promise.all([activity.momentsOf(actor.userId, range), eventsIn(calendar, actor, range)]);
  const { busy, handled } = await asUser(database, actor, async (transaction) => {
    const hours = await timedHoursOf(transaction, actor, range);
    return {
      busy: [...hours, ...(await eventsStillSuggested(transaction, actor, events, range, hours))],
      handled: await handledAmong(transaction, actor, moments),
    };
  });
  return blocksOf(moments, busy, (moment) => handled.has(momentKeyOf(moment)))
    .filter((block) => startsWithin(block, asked))
    .map((block) => ({ block, suggestion: suggestionOf(block, day.timeZone) }));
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

export async function approveActivitySuggestion(database: Database, actor: Actor, sources: ActivitySources, input: ActivitySuggestionApproval) {
  const day = validatedDay(input);
  const { block, suggestion } = await suggestedBlock(database, actor, sources, day, input.id);
  const { startsAt, endsAt, moments } = block;
  const { hour, origin } = hourOf({ source: "activity", date: suggestion.date, note: suggestion.note, startsAt, endsAt }, input, day.timeZone);
  return asUser(database, actor, async (transaction) => {
    await markHandled(transaction, actor, moments);
    return addTimeEntryIn(transaction, actor, hour, origin);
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
