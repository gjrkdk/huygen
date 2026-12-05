import { inWorkspace, timeEntries, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "./project";
import { auditValuesOf, entryOf, selectTimeEntries, validatedDetails, type TimeEntryDetails } from "./time-entry";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { TimeEntryOnInvoice } from "./time-entry-on-invoice";

export async function changeTimeEntry(database: Database, actor: Actor, entryId: string, input: TimeEntryDetails) {
  const details = validatedDetails(input);
  if (!isUuid(entryId)) throw new TimeEntryNotFound();

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select().from(timeEntries).where(entryOf(actor, entryId)).for("update");
    if (!before) throw new TimeEntryNotFound();
    if (before.invoiceLineId) throw new TimeEntryOnInvoice();
    const [after] = await transaction.update(timeEntries).set(details).where(entryOf(actor, entryId)).returning();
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
