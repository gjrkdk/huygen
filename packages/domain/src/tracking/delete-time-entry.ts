import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, entryOf } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";

export async function deleteTimeEntry(database: Database, actor: Actor, entryId: string) {
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select().from(timeEntries).where(entryOf(actor, entryId)).for("update");
    if (!before) throw new TimeEntryNotFound();
    if (before.invoiceLineId) throw new TimeEntryOnInvoice();
    await transaction.delete(timeEntries).where(entryOf(actor, entryId));
    await recordAudit(transaction, actor, {
      action: "time_entry.deleted",
      subjectId: entryId,
      before: auditValuesOf(before),
      after: null,
    });
  });
}
