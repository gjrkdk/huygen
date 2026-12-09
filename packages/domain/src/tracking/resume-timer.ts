import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { minutesInADay } from "./duration";
import { isUuid } from "./project";
import { stopRunningTimer, waitForOtherTimerActionsOfMember } from "./running-timer";
import { auditValuesOf, entryOf, lockedEditableEntry, selectTimeEntries } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryNotResumable } from "./time-entry-not-resumable";

export interface Resumption {
  today: string;
}

export async function resumeTimer(
  database: Database,
  actor: Actor,
  entryId: string,
  { today }: Resumption,
  startsAt = new Date(),
) {
  rejectInvalid<keyof Resumption>({ today: isCalendarDate(today) ? undefined : "Send today's date, such as 2026-12-04." });
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await waitForOtherTimerActionsOfMember(transaction, actor);
    const before = await lockedEditableEntry(transaction, actor, entryId);
    const resumable = before.durationMinutes !== null && before.durationMinutes < minutesInADay && before.date === today;
    if (!resumable) throw new TimeEntryNotResumable();
    await stopRunningTimer(transaction, actor, startsAt);
    const [after] = await transaction
      .update(timeEntries)
      .set({ durationMinutes: null, minutesBeforeRun: before.durationMinutes!, startsAt, endsAt: null })
      .where(entryOf(actor, entryId))
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.timer_resumed",
      subjectId: entryId,
      before: auditValuesOf(before),
      after: auditValuesOf(after!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId });
    return entry!;
  });
}
