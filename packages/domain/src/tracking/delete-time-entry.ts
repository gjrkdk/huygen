import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, entryOf } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";

export async function deleteTimeEntry(database: Database, actor: Actor, entryId: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [deleted] = await transaction
      .delete(timeEntries)
      .where(entryOf(actor, entryId))
      .returning();
    if (!deleted) throw new TimeEntryNotFound();
    await recordAudit(transaction, actor, {
      action: "time_entry.deleted",
      subjectId: entryId,
      before: auditValuesOf(deleted),
      after: null,
    });
  });
}
