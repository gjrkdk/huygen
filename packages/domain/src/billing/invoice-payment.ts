import { and, eq, inArray, invoicePayments, type Transaction } from "@huygen/db";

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
