import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, entryOf, lockedEditableEntry } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";

export async function deleteTimeEntry(database: Database, actor: Actor, entryId: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await lockedEditableEntry(transaction, actor, entryId);
    await transaction.delete(timeEntries).where(entryOf(actor, entryId));
    await recordAudit(transaction, actor, {
      action: "time_entry.deleted",
      subjectId: entryId,
      before: auditValuesOf(before),
      after: null,
    });
  });
}
