import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { sourceColumnsOf } from "../identity/channel";
import type { Actor } from "../identity/identity";
import { stopRunningTimer, waitForOtherTimerActionsOfMember } from "./running-timer";
import {
  auditValuesOf,
  projectAndRate,
  rejectUnavailableTask,
  selectTimeEntries,
  validatedTimerDetails,
  type TimerDetails,
} from "./time-entry";

export async function startTimer(database: Database, actor: Actor, input: TimerDetails, startsAt = new Date()) {
  const details = validatedTimerDetails(input);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const projectWithRate = await projectAndRate(transaction, actor.workspaceId, details);
    await rejectUnavailableTask(transaction, actor.workspaceId, details);
    await waitForOtherTimerActionsOfMember(transaction, actor);
    await stopRunningTimer(transaction, actor, startsAt);
    const [started] = await transaction
      .insert(timeEntries)
      .values({ workspaceId: actor.workspaceId, userId: actor.userId, ...details, ...projectWithRate, ...sourceColumnsOf(actor), startsAt })
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.timer_started",
      subjectId: started!.id,
      before: null,
      after: auditValuesOf(started!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId: started!.id });
    return entry!;
  });
}
