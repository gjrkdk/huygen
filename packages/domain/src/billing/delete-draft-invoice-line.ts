import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { editableDraft, lineOn } from "./editable-draft";
import { lineAuditValuesOf } from "./invoice";
import { LastInvoiceLine } from "./invoice-errors";
import { loadInvoice, removeInvoiceLine } from "./invoice-store";

export async function deleteDraftInvoiceLine(database: Database, actor: Actor, invoiceId: string, lineId: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await editableDraft(transaction, actor.workspaceId, invoiceId);
    const line = lineOn(invoice, lineId);
    if (invoice.lines.length === 1) throw new LastInvoiceLine();
    await removeInvoiceLine(transaction, actor, line.id);
    await recordAudit(transaction, actor, {
      action: "invoice.line_deleted",
      subjectId: invoice.id,
      before: { ...lineAuditValuesOf(line), timeEntryIds: line.entries.map((entry) => entry.id) },
      after: null,
    });
    return (await loadInvoice(transaction, actor.workspaceId, invoice.id))!;
  });
}
