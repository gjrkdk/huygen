import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { NoRunningTimer } from "./no-running-timer";
import { stopRunningTimer, waitForOtherTimerActionsOfMember } from "./running-timer";
import { selectTimeEntries } from "./time-entry";

export async function stopTimer(database: Database, actor: Actor, stoppedAt = new Date()) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await waitForOtherTimerActionsOfMember(transaction, actor);
    const stopped = await stopRunningTimer(transaction, actor, stoppedAt);
    if (!stopped) throw new NoRunningTimer();
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId: stopped.id });
    return entry!;
  });
}
