import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { selectTimeEntries, type TimeEntry } from "./time-entry";

export interface Day {
  date: string;
  totalMinutes: number;
  entries: TimeEntry[];
}

export async function listTimeEntries(database: Database, actor: Actor): Promise<Day[]> {
  const entries = await inWorkspace(database, actor.workspaceId, (transaction) =>
    selectTimeEntries(transaction, actor.workspaceId, actor.userId),
  );
  const days: Day[] = [];
  for (const entry of entries) {
    const day = days.at(-1);
    if (day?.date === entry.date) {
      day.entries.push(entry);
      day.totalMinutes += entry.durationMinutes ?? entry.minutesBeforeRun;
    } else {
      days.push({ date: entry.date, totalMinutes: entry.durationMinutes ?? entry.minutesBeforeRun, entries: [entry] });
    }
  }
  return days;
}
