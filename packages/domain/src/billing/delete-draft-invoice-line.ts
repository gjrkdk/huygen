import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingDraft, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { lineAuditValuesWithEntriesOf, lineOn, withoutLine } from "./invoice";
import { saveInvoice } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

export async function deleteDraftInvoiceLine(
  database: Database,
  actor: Actor,
  invoiceId: string,
  lineId: string,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const before = await existingDraft(transaction, actor.workspaceId, invoiceId);
    const after = withoutLine(before, lineId);
    await saveInvoice(transaction, actor, after);
    const line = lineOn(before, lineId);
    await recordAudit(transaction, actor, {
      action: "invoice.line_deleted",
      subjectId: after.id,
      before: lineAuditValuesWithEntriesOf(line),
      after: null,
    });
    return withDatesThatApply(transaction, actor.workspaceId, after, today);
  });
}
