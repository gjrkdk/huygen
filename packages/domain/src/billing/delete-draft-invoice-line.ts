import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { editableDraft } from "./editable-draft";
import { lineAuditValuesOf, lineOn, withoutLine } from "./invoice";
import { saveInvoice } from "./invoice-store";

export async function deleteDraftInvoiceLine(database: Database, actor: Actor, invoiceId: string, lineId: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await editableDraft(transaction, actor.workspaceId, invoiceId);
    const after = withoutLine(before, lineId);
    await saveInvoice(transaction, actor, after);
    const line = lineOn(before, lineId);
    await recordAudit(transaction, actor, {
      action: "invoice.line_deleted",
      subjectId: after.id,
      before: { ...lineAuditValuesOf(line), timeEntryIds: line.entries.map((entry) => entry.id) },
      after: null,
    });
    return after;
  });
}
