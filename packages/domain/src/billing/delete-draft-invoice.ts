import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { existingDraft } from "./get-invoice";
import { auditValuesOf } from "./invoice";
import { removeInvoice } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

export async function deleteDraftInvoice(database: Database, actor: Actor, invoiceId: string) {
  refuseUnlessAdmin(actor, "invoices");
  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await existingDraft(transaction, actor.workspaceId, invoiceId);
    await removeInvoice(transaction, actor, invoice.id);
    await recordAudit(transaction, actor, {
      action: "invoice.draft_deleted",
      subjectId: invoice.id,
      before: auditValuesOf(invoice),
      after: null,
    });
  });
}
