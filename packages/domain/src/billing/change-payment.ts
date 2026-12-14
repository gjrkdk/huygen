import { and, eq, invoicePayments, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { existingInvoice, withDatesThatApply } from "./get-invoice";
import { InvoiceNotPayable } from "./invoice-errors";
import { loadPaidOn } from "./invoice-payment";
import { estimatingRateIn } from "./national-vat";

export async function changePayment(transaction: Transaction, actor: Actor, invoiceId: string, paidOn: string | null, today: string) {
  const { workspaceId } = actor;
  const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
  if (invoice.status === "draft" || invoice.status === "credit_note") throw new InvoiceNotPayable();
  const before = await loadPaidOn(transaction, workspaceId, invoice.id);
  if (before !== paidOn) {
    await storePayment(transaction, workspaceId, invoice.id, paidOn);
    await recordAudit(transaction, actor, {
      action: paidOn === null ? "invoice.payment_cleared" : "invoice.marked_as_paid",
      subjectId: invoice.id,
      before: { paidOn: before },
      after: { paidOn },
    });
  }
  return withDatesThatApply(transaction, workspaceId, invoice, today, estimatingRateIn(transaction));
}

async function storePayment(transaction: Transaction, workspaceId: string, invoiceId: string, paidOn: string | null) {
  if (paidOn === null) {
    await transaction
      .delete(invoicePayments)
      .where(and(eq(invoicePayments.workspaceId, workspaceId), eq(invoicePayments.invoiceId, invoiceId)));
    return;
  }
  await transaction
    .insert(invoicePayments)
    .values({ workspaceId, invoiceId, paidOn })
    .onConflictDoUpdate({ target: [invoicePayments.workspaceId, invoicePayments.invoiceId], set: { paidOn } });
}
