import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { isUuid } from "../tracking/project";
import { lastInvoiceOfSeries } from "./invoice-numbering";
import { partiesAndDatesOf, validatedToday } from "./invoice-dates";
import { InvoiceFinalised, InvoiceNotFound } from "./invoice-errors";
import { loadEInvoice, loadInvoice, type Invoice } from "./invoice-store";

export type InvoiceWithDates = Awaited<ReturnType<typeof withDatesThatApply>>;

export async function existingInvoice(
  transaction: Transaction,
  workspaceId: string,
  invoiceId: string,
  { forUpdate = false } = {},
) {
  const invoice = isUuid(invoiceId) ? await loadInvoice(transaction, workspaceId, invoiceId, { forUpdate }) : undefined;
  if (!invoice) throw new InvoiceNotFound();
  return invoice;
}

export async function existingDraft(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
  if (invoice.status !== "draft") throw new InvoiceFinalised();
  return invoice;
}

export async function withDatesThatApply(transaction: Transaction, workspaceId: string, invoice: Invoice, today: string) {
  const { taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply } = await partiesAndDatesOf(
    transaction,
    workspaceId,
    invoice,
    today,
  );
  const laterInvoice = invoice.status === "draft" ? await laterInvoiceThan(transaction, workspaceId, datesThatApply.invoiceDate) : null;
  const eInvoice = invoice.status === "draft" ? null : await loadEInvoice(transaction, workspaceId, invoice.id);
  return { ...invoice, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply, laterInvoice, eInvoice };
}

async function laterInvoiceThan(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const last = await lastInvoiceOfSeries(transaction, workspaceId, invoiceDate);
  return last && last.invoiceDate > invoiceDate ? last : null;
}

export function getInvoice(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    withDatesThatApply(transaction, actor.workspaceId, await existingInvoice(transaction, actor.workspaceId, invoiceId), today),
  );
}
