import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { InvalidInput } from "../invalid-input";
import { editableDraft } from "./editable-draft";
import { loadInvoice, reorderInvoiceLines } from "./invoice-store";

function namesEveryLineOnce(lineIds: string[], currentLineIds: string[]) {
  const named = new Set(lineIds);
  return (
    named.size === lineIds.length &&
    named.size === currentLineIds.length &&
    currentLineIds.every((lineId) => named.has(lineId))
  );
}

export async function reorderDraftInvoiceLines(database: Database, actor: Actor, invoiceId: string, lineIds: string[]) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await editableDraft(transaction, actor.workspaceId, invoiceId);
    const currentLineIds = invoice.lines.map((line) => line.id);
    if (!namesEveryLineOnce(lineIds, currentLineIds)) {
      throw new InvalidInput({ lineIds: "Give every line of the draft once, in the new order." });
    }
    if (lineIds.every((lineId, index) => lineId === currentLineIds[index])) return invoice;
    await reorderInvoiceLines(transaction, actor.workspaceId, lineIds);
    await recordAudit(transaction, actor, {
      action: "invoice.lines_reordered",
      subjectId: invoice.id,
      before: { lineIds: currentLineIds },
      after: { lineIds },
    });
    return (await loadInvoice(transaction, actor.workspaceId, invoice.id))!;
  });
}
