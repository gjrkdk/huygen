import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { minutesCounted, selectTimeEntries, timeOfPerson, type PersonFilter, type TimeEntry } from "./time-entry";

export interface Day {
  date: string;
  totalMinutes: number;
  entries: TimeEntry[];
}

export async function listTimeEntries(database: Database, actor: Actor, filter: PersonFilter = {}): Promise<Day[]> {
  const people = timeOfPerson(actor, filter);
  const entries = await inWorkspace(database, actor.workspaceId, (transaction) =>
    selectTimeEntries(transaction, actor, { people }),
  );
  const days: Day[] = [];
  for (const entry of entries) {
    const day = days.at(-1);
    if (day?.date === entry.date) {
      day.entries.push(entry);
      day.totalMinutes += minutesCounted(entry);
    } else {
      days.push({ date: entry.date, totalMinutes: minutesCounted(entry), entries: [entry] });
    }
  }
  return days;
}
