import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import {
  auditValuesOf,
  entryOf,
  lockedEditableEntry,
  projectAndRate,
  selectTimeEntries,
  validatedDetails,
  type TimeEntryDetails,
} from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";

export async function changeTimeEntry(database: Database, actor: Actor, entryId: string, input: TimeEntryDetails) {
  const details = validatedDetails(input);
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await lockedEditableEntry(transaction, actor, entryId);
    const newProjectAndRate =
      details.projectId === before.projectId && details.date === before.date
        ? {}
        : await projectAndRate(transaction, actor.workspaceId, details.projectId, details.date);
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
    const [entry] = await selectTimeEntries(transaction, actor.workspaceId, actor.userId, entryId);
    return entry!;
  });
}
