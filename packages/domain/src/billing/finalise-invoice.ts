import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import { claimedConfirmation, issueConfirmation } from "../confirmation/confirmation";
import type { Actor } from "../identity/identity";
import { draftAsItsClientHasIt, saveDraftAsItsClientHasIt } from "./follow-client";
import { withoutEcb, type FetchReferenceRates } from "./exchange-rate";
import { existingDraft } from "./get-invoice";
import { auditValuesOf, finalised, type IdentifiedDraft } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, eInvoiceOf, storedPdfOf, sellerContactMissingFrom, storedXmlOf, type RenderInvoicePdf } from "./invoice-document";
import { nextInvoiceNumber, takeNextInvoiceNumber } from "./invoice-numbering";
import { ClientVatNumberMissing, NoExchangeRate } from "./invoice-errors";
import {
  currenciesToAsk,
  fixedRateIn,
  storableNationalVat,
  validatedManualRate,
  vatToConvert,
  type ManualRate,
  type RateOf,
} from "./national-vat";
import { saveFinalisedInvoice } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

const action = "finalise_invoice";

interface Finalising {
  today: string;
  rateOf: RateOf;
}

async function finalisableDocumentOf(transaction: Transaction, workspaceId: string, draft: IdentifiedDraft, { today, rateOf }: Finalising) {
  const document = await documentOf(transaction, workspaceId, draft, today, rateOf);
  const { invoice, seller, client } = document;
  if (invoice.taxTreatment.kind === "reverse_charge" && !client.vatNumber) throw new ClientVatNumberMissing();
  const conversion = vatToConvert(invoice, seller.country);
  if (conversion && !invoice.nationalVat) throw new NoExchangeRate(currenciesToAsk(conversion));
  storableNationalVat(invoice.nationalVat);
  return document;
}

async function finalisationPreviewOf(transaction: Transaction, workspaceId: string, stored: IdentifiedDraft, finalising: Finalising) {
  const draft = await draftAsItsClientHasIt(transaction, workspaceId, stored);
  const { invoice } = await finalisableDocumentOf(transaction, workspaceId, draft, finalising);
  const { invoiceDate, dueDate } = invoice.datesThatApply;
  const finalisation = {
    invoiceId: invoice.id,
    client: invoice.client,
    number: await nextInvoiceNumber(transaction, workspaceId, invoiceDate),
    invoiceDate,
    dueDate,
    total: invoice.totals.total,
  };
  const fingerprinted = {
    ...finalisation,
    draft: auditValuesOf(invoice),
    includesTimeSpecification: invoice.includesTimeSpecification,
    includesPeople: invoice.includesPeople,
    taxName: invoice.taxName,
    nationalVat: invoice.nationalVat,
  };
  return { finalisation, fingerprinted };
}

type ConfirmNumber = (number: string) => void;

async function finalisedDraft(
  transaction: Transaction,
  actor: Actor,
  stored: IdentifiedDraft,
  render: RenderInvoicePdf,
  finalising: Finalising,
  confirmNumber: ConfirmNumber = () => undefined,
) {
  const { workspaceId } = actor;
  const draft = await saveDraftAsItsClientHasIt(transaction, actor, stored);
  const { invoice: dated, seller, client } = await finalisableDocumentOf(transaction, workspaceId, draft, finalising);
  const number = await takeNextInvoiceNumber(transaction, workspaceId, dated.datesThatApply.invoiceDate);
  confirmNumber(number);
  const invoice = finalised(dated, number, { ...dated.datesThatApply, taxName: dated.taxName, nationalVat: dated.nationalVat });
  const pdf = await storedPdfOf(render, { invoice, seller, client });
  const xml = storedXmlOf({ invoice, seller, client });
  await saveFinalisedInvoice(transaction, workspaceId, invoice, pdf, xml);
  await recordAudit(transaction, actor, {
    action: "invoice.finalised",
    subjectId: invoice.id,
    before: { status: draft.status, number: draft.number, invoiceDate: draft.invoiceDate, dueDate: draft.dueDate },
    after: {
      status: invoice.status,
      number: invoice.number,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      taxName: invoice.taxName,
      nationalVat: invoice.nationalVat,
      pdfSha256: pdf.sha256,
      xmlSha256: xml.sha256,
    },
  });
  return { ...invoice, eInvoice: eInvoiceOf(xml), eInvoiceFormat: xml.format, sellerContactMissing: sellerContactMissingFrom(seller) };
}

function finalisingIn(transaction: Transaction, today: string, fetchReferenceRates: FetchReferenceRates, manualRate: ManualRate): Finalising {
  return { today, rateOf: fixedRateIn(transaction, fetchReferenceRates, validatedManualRate(manualRate)) };
}

export function finaliseInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
  fetchReferenceRates = withoutEcb,
  manualRate: ManualRate = {},
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const finalising = finalisingIn(transaction, today, fetchReferenceRates, manualRate);
    return finalisedDraft(transaction, actor, await existingDraft(transaction, workspaceId, invoiceId), render, finalising);
  });
}

export function previewInvoiceFinalisation(
  database: Database,
  actor: Actor,
  invoiceId: string,
  today = todayInUtc(),
  fetchReferenceRates = withoutEcb,
  manualRate: ManualRate = {},
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const finalising = finalisingIn(transaction, today, fetchReferenceRates, manualRate);
    const draft = await existingDraft(transaction, workspaceId, invoiceId);
    const { finalisation, fingerprinted } = await finalisationPreviewOf(transaction, workspaceId, draft, finalising);
    const confirmation = await issueConfirmation(transaction, actor, { action, subjectId: draft.id, preview: fingerprinted });
    return { finalisation, confirmation };
  });
}

export function finaliseConfirmedInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  code: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
  fetchReferenceRates = withoutEcb,
  manualRate: ManualRate = {},
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const finalising = finalisingIn(transaction, today, fetchReferenceRates, manualRate);
    const confirmation = await claimedConfirmation(transaction, actor, { action, subjectId: invoiceId, code });
    const draft = await existingDraft(transaction, workspaceId, invoiceId);
    const { finalisation, fingerprinted } = await finalisationPreviewOf(transaction, workspaceId, draft, finalising);
    confirmation.rejectIfChanged(fingerprinted);
    const confirmNumber = (number: string) => confirmation.rejectIfChanged({ ...fingerprinted, number });
    return { finalisation, invoice: await finalisedDraft(transaction, actor, draft, render, finalising, confirmNumber) };
  });
}
