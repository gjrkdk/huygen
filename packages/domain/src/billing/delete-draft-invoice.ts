import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { isUuid } from "../tracking/project";
import { auditValuesOf } from "./invoice";
import { InvoiceNotFound } from "./invoice-errors";
import { loadInvoice, removeInvoice } from "./invoice-store";

export async function deleteDraftInvoice(database: Database, actor: Actor, invoiceId: string) {
  if (!isUuid(invoiceId)) throw new InvoiceNotFound();

  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await loadInvoice(transaction, actor.workspaceId, invoiceId, { forUpdate: true });
    if (!invoice) throw new InvoiceNotFound();
    await removeInvoice(transaction, actor.workspaceId, invoice.id);
    await recordAudit(transaction, actor, {
      action: "invoice.draft_deleted",
      subjectId: invoice.id,
      before: auditValuesOf(invoice),
      after: null,
    });
  });
}
