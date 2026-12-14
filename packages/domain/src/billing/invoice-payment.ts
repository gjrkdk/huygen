import { and, eq, inArray, inWorkspace, invoicePayments, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { isCalendarDate, todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { rejectInvalid } from "../invalid-input";
import { existingInvoice, withDatesThatApply } from "./get-invoice";
import { validatedToday } from "./invoice-dates";
import { InvoiceNotPayable } from "./invoice-errors";
import { estimatingRateIn } from "./national-vat";

export interface Payment {
  paidOn: string;
}

export async function loadPaidOnByInvoice(transaction: Transaction, workspaceId: string, invoiceIds?: string[]) {
  const rows = await transaction
    .select()
    .from(invoicePayments)
    .where(and(eq(invoicePayments.workspaceId, workspaceId), invoiceIds ? inArray(invoicePayments.invoiceId, invoiceIds) : undefined));
  return new Map(rows.map(({ invoiceId, paidOn }) => [invoiceId, paidOn]));
}

export async function loadPaidOn(transaction: Transaction, workspaceId: string, invoiceId: string) {
  return (await loadPaidOnByInvoice(transaction, workspaceId, [invoiceId])).get(invoiceId) ?? null;
}

export async function markInvoiceAsPaid(database: Database, actor: Actor, invoiceId: string, { paidOn }: Payment, today = todayInUtc()) {
  validatedToday(today);
  rejectInvalid({ paidOn: isCalendarDate(paidOn) ? undefined : "Give the payment date, such as 2026-12-10." });
  return changePayment(database, actor, invoiceId, paidOn, today);
}

export async function clearInvoicePayment(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  validatedToday(today);
  return changePayment(database, actor, invoiceId, null, today);
}

function changePayment(database: Database, actor: Actor, invoiceId: string, paidOn: string | null, today: string) {
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
    if (invoice.status === "draft" || invoice.status === "credit_note") throw new InvoiceNotPayable();
    const before = await loadPaidOn(transaction, workspaceId, invoice.id);
    if (paidOn === null) {
      await transaction
        .delete(invoicePayments)
        .where(and(eq(invoicePayments.workspaceId, workspaceId), eq(invoicePayments.invoiceId, invoice.id)));
    } else {
      await transaction
        .insert(invoicePayments)
        .values({ workspaceId, invoiceId: invoice.id, paidOn })
        .onConflictDoUpdate({ target: [invoicePayments.workspaceId, invoicePayments.invoiceId], set: { paidOn } });
    }
    await recordAudit(transaction, actor, {
      action: paidOn === null ? "invoice.payment_cleared" : "invoice.marked_as_paid",
      subjectId: invoice.id,
      before: { paidOn: before },
      after: { paidOn },
    });
    return withDatesThatApply(transaction, workspaceId, invoice, today, estimatingRateIn(transaction));
  });
}
