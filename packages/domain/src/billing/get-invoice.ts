import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { isUuid } from "../tracking/project";
import { eInvoiceFormatOf } from "./e-invoice-xml";
import { lastInvoiceOfSeries } from "./invoice-numbering";
import type { FetchReferenceRates } from "./exchange-rate";
import { partiesAndDatesOf, validatedToday } from "./invoice-dates";
import { InvoiceFinalised, InvoiceNotFound } from "./invoice-errors";
import { sellerContactMissingFrom } from "./invoice-document";
import { loadPaidOn } from "./invoice-payment";
import { progressOf } from "./invoice-progress";
import { loadSends } from "./invoice-sends";
import { loadEInvoice, loadInvoice, type Invoice } from "./invoice-store";
import { estimatingRateIn, type RateOf } from "./national-vat";
import { refuseUnlessAdmin } from "../identity/admins-only";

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

export async function withDatesThatApply(
  transaction: Transaction,
  workspaceId: string,
  invoice: Invoice,
  today: string,
  rateOf?: RateOf,
) {
  const { seller, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply, nationalVat } = await partiesAndDatesOf(
    transaction,
    workspaceId,
    invoice,
    today,
    rateOf,
  );
  const laterInvoice = invoice.status === "draft" ? await laterInvoiceThan(transaction, workspaceId, datesThatApply.invoiceDate) : null;
  const eInvoice = invoice.status === "draft" ? null : await loadEInvoice(transaction, workspaceId, invoice.id);
  const eInvoiceFormat = eInvoice?.format ?? eInvoiceFormatOf(seller.country).format;
  const sends = invoice.status === "draft" ? [] : await loadSends(transaction, workspaceId, invoice.id);
  const paidOn = invoice.status === "draft" ? null : await loadPaidOn(transaction, workspaceId, invoice.id);
  return { ...invoice, sends, paidOn, progress: progressOf(invoice, sends, paidOn, today), taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply, nationalVat, laterInvoice, eInvoice, eInvoiceFormat, sellerContactMissing: sellerContactMissingFrom(seller) };
}

async function laterInvoiceThan(transaction: Transaction, workspaceId: string, invoiceDate: string) {
  const last = await lastInvoiceOfSeries(transaction, workspaceId, invoiceDate);
  return last && last.invoiceDate > invoiceDate ? last : null;
}

export function getInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  today = todayInUtc(),
  fetchReferenceRates?: FetchReferenceRates,
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, actor.workspaceId, invoiceId);
    return withDatesThatApply(transaction, actor.workspaceId, invoice, today, estimatingRateIn(transaction, fetchReferenceRates));
  });
}
