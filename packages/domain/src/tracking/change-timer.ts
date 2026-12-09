import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { NoRunningTimer } from "./no-running-timer";
import { runningEntryOf, waitForOtherTimerActionsOfMember } from "./running-timer";
import {
  auditValuesOf,
  entryOf,
  checkedProjectChange,
  lockProjectAgainstRateChanges,
  selectTimeEntries,
  validatedTimerChange,
  type TimerChange,
} from "./time-entry";

export async function changeTimer(database: Database, actor: Actor, input: TimerChange) {
  const change = validatedTimerChange(input);

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await waitForOtherTimerActionsOfMember(transaction, actor);
    await lockProjectAgainstRateChanges(transaction, actor.workspaceId, change.projectId);
    const [before] = await transaction.select().from(timeEntries).where(runningEntryOf(actor)).for("update");
    if (!before) throw new NoRunningTimer();
    const newProjectAndRate = await checkedProjectChange(transaction, actor.workspaceId, before, {
      ...change,
      date: before.date,
    });
    const [after] = await transaction
      .update(timeEntries)
      .set({ ...change, ...newProjectAndRate })
      .where(entryOf(actor, before.id))
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.changed",
      subjectId: before.id,
      before: auditValuesOf(before),
      after: auditValuesOf(after!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId: before.id });
    return entry!;
  });
}
