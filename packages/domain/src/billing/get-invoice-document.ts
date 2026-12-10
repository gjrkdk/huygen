import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { existingInvoice } from "./get-invoice";
import { partiesAndDatesOf, validatedToday } from "./invoice-dates";
import type { Invoice } from "./invoice-store";

export type InvoiceDocument = Awaited<ReturnType<typeof documentOf>>;

export type RenderInvoicePdf = (document: InvoiceDocument) => Promise<Uint8Array<ArrayBuffer>>;

export async function documentOf(transaction: Transaction, workspaceId: string, invoice: Invoice, today: string) {
  const { seller, client, paymentTermDays, datesThatApply } = await partiesAndDatesOf(transaction, workspaceId, invoice, today);
  return { invoice: { ...invoice, paymentTermDays, datesThatApply }, seller, client };
}

export function getInvoiceDocument(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    documentOf(transaction, actor.workspaceId, await existingInvoice(transaction, actor.workspaceId, invoiceId), today),
  );
}
