import type { Transaction } from "@huygen/db";
import { partiesAndDatesOf } from "./invoice-dates";
import type { Invoice } from "./invoice-store";

export type InvoiceDocument = Awaited<ReturnType<typeof documentOf>>;

export type RenderInvoicePdf = (document: InvoiceDocument) => Promise<Uint8Array<ArrayBuffer>>;

export async function documentOf<Shown extends Invoice>(transaction: Transaction, workspaceId: string, invoice: Shown, today: string) {
  const { seller, client, paymentTermDays, datesThatApply } = await partiesAndDatesOf(transaction, workspaceId, invoice, today);
  return { invoice: { ...invoice, paymentTermDays, datesThatApply }, seller, client };
}
