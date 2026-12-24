import type { Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { NoActivitySourceConnected, type ActivitySource } from "./activity/activity-source";
import { approveReadyActivitySuggestions, readyActivitySuggestions } from "./activity/activity-suggestions";
import { NoCalendarConnected, type Calendar } from "./calendar/calendar";
import { approveReadyCalendarSuggestions, readyCalendarSuggestions } from "./calendar/calendar-suggestions";
import { asUserRemembering } from "./choices-lock";
import { validatedDay, type SuggestionDay } from "./suggestion";

export interface SuggestionSources {
  activity: ActivitySource | null;
  calendar: Calendar | null;
}

function nullWhenNotConnected(error: unknown) {
  if (error instanceof NoCalendarConnected || error instanceof NoActivitySourceConnected) return null;
  throw error;
}

export async function approveAllSuggestions(database: Database, actor: Actor, { activity, calendar }: SuggestionSources, input: SuggestionDay) {
  const day = validatedDay(input);
  const [events, blocks] = await Promise.all([
    calendar && readyCalendarSuggestions(database, actor, calendar, day).catch(nullWhenNotConnected),
    readyActivitySuggestions(database, actor, { activity, calendar }, day).catch(nullWhenNotConnected),
  ]);
  if (!events && !blocks) throw new NoActivitySourceConnected();
  return asUserRemembering(database, actor, async (transaction) => {
    const entries = [
      ...(await approveReadyCalendarSuggestions(transaction, actor, events ?? [], day.timeZone)),
      ...(await approveReadyActivitySuggestions(transaction, actor, blocks ?? [], day.timeZone)),
    ];
    return entries.sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
  });
}
