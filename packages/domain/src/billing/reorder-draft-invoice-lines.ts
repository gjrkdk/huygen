import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { withLinesInOrder, type Invoice } from "./invoice";
import { saveInvoice } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

const lineIdsOf = (invoice: Invoice) => invoice.lines.map((line) => line.id);

export async function reorderDraftInvoiceLines(
  database: Database,
  actor: Actor,
  invoiceId: string,
  lineIds: string[],
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const after = withLinesInOrder(before, lineIds);
    if (after === before) return withDatesThatApply(transaction, actor.workspaceId, before, today);
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.lines_reordered",
      subjectId: after.id,
      before: { lineIds: lineIdsOf(before) },
      after: { lineIds: lineIdsOf(after) },
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
