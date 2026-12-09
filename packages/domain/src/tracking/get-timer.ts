import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { runningEntryOf } from "./running-timer";
import { selectTimeEntries, type TimeEntry } from "./time-entry";

export async function getTimer(database: Database, actor: Actor): Promise<TimeEntry | null> {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [running] = await transaction.select({ id: timeEntries.id }).from(timeEntries).where(runningEntryOf(actor));
    if (!running) return null;
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId: running.id });
    return entry!;
  });
}
