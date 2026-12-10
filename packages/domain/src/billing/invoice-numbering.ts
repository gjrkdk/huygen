import { invoiceNumberSeries, sql, type Transaction } from "@huygen/db";

const firstNumber = 1;
const numberWidth = 4;

export async function takeNextInvoiceNumber(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const year = invoiceDate.slice(0, 4);
  const { nextNumber } = invoiceNumberSeries;
  const [taken] = await transaction
    .insert(invoiceNumberSeries)
    .values({ workspaceId, key: year, nextNumber: firstNumber + 1 })
    .onConflictDoUpdate({
      target: [invoiceNumberSeries.workspaceId, invoiceNumberSeries.key],
      set: { nextNumber: sql`${nextNumber} + 1` },
    })
    .returning({ number: sql<number>`${nextNumber} - 1` });
  return `${year}-${String(taken!.number).padStart(numberWidth, "0")}`;
}
