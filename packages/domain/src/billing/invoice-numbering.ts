import { invoiceNumberSeries, sql, type Transaction } from "@huygen/db";

const digits = 4;

export async function nextInvoiceNumber(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const year = invoiceDate.slice(0, 4);
  const [series] = await transaction
    .insert(invoiceNumberSeries)
    .values({ workspaceId, key: year, nextNumber: 2 })
    .onConflictDoUpdate({
      target: [invoiceNumberSeries.workspaceId, invoiceNumberSeries.key],
      set: { nextNumber: sql`${invoiceNumberSeries.nextNumber} + 1` },
    })
    .returning({ nextNumber: invoiceNumberSeries.nextNumber });
  return `${year}-${String(series!.nextNumber - 1).padStart(digits, "0")}`;
}
