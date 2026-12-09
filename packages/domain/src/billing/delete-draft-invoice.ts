import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { editableDraft } from "./editable-draft";
import { auditValuesOf } from "./invoice";
import { removeInvoice } from "./invoice-store";

export async function deleteDraftInvoice(database: Database, actor: Actor, invoiceId: string) {
  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await editableDraft(transaction, actor.workspaceId, invoiceId);
    await removeInvoice(transaction, actor, invoice.id);
    await recordAudit(transaction, actor, {
      action: "invoice.draft_deleted",
      subjectId: invoice.id,
      before: auditValuesOf(invoice),
      after: null,
    });
  });
}
