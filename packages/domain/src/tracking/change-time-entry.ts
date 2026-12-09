import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import {
  auditValuesOf,
  entryOf,
  lockProjectAgainstRateChanges,
  lockedEditableEntry,
  projectAndRate,
  rejectUnavailableTask,
  selectTimeEntries,
  validatedDetails,
  type TimeEntryDetails,
} from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryRunning } from "./time-entry-running";

export async function changeTimeEntry(database: Database, actor: Actor, entryId: string, input: TimeEntryDetails) {
  const details = validatedDetails(input);
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await lockProjectAgainstRateChanges(transaction, actor.workspaceId, details.projectId);
    const before = await lockedEditableEntry(transaction, actor, entryId);
    if (before.durationMinutes === null) throw new TimeEntryRunning();
    const newProjectAndRate =
      details.projectId === before.projectId && details.date === before.date
        ? {}
        : await projectAndRate(transaction, actor.workspaceId, details.projectId, details.date);
    const keepsTask = details.projectId === before.projectId && details.taskId === before.taskId;
    if (!keepsTask) await rejectUnavailableTask(transaction, actor.workspaceId, details);
    const [after] = await transaction
      .update(timeEntries)
      .set({ ...details, ...newProjectAndRate })
      .where(entryOf(actor, entryId))
      .returning();
    await recordAudit(transaction, actor, {
      action: "time_entry.changed",
      subjectId: entryId,
      before: auditValuesOf(before),
      after: auditValuesOf(after!),
    });
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, { entryId });
    return entry!;
  });
}
