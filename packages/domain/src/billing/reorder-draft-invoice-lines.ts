import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { editableDraft } from "./editable-draft";
import { withLinesInOrder, type Invoice } from "./invoice";
import { saveInvoice } from "./invoice-store";

const lineIdsOf = (invoice: Invoice) => invoice.lines.map((line) => line.id);

export async function reorderDraftInvoiceLines(database: Database, actor: Actor, invoiceId: string, lineIds: string[]) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await editableDraft(transaction, actor.workspaceId, invoiceId);
    const after = withLinesInOrder(before, lineIds);
    if (after === before) return before;
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.lines_reordered",
      subjectId: after.id,
      before: { lineIds: lineIdsOf(before) },
      after: { lineIds: lineIdsOf(after) },
    });
    return after;
  });
}
