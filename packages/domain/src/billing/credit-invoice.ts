import { randomUUID } from "node:crypto";
import { inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import { claimedConfirmation, issueConfirmation } from "../confirmation/confirmation";
import type { Actor } from "../identity/identity";
import { releaseTimeEntriesAtTheirValidRate } from "../tracking/invoiceable-time";
import { existingInvoice } from "./get-invoice";
import { auditValuesOf, creditNoteOf, entriesOf, identified, type FinalisedInvoice, type Identified } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, eInvoiceOf, sellerContactMissingFrom, storedPdfOf, storedXmlOf, type RenderInvoicePdf } from "./invoice-document";
import { InvoiceCredited, InvoiceNotCreditable } from "./invoice-errors";
import { nextInvoiceNumber, takeNextInvoiceNumber } from "./invoice-numbering";
import { recordCreditedTimeEntries, saveCreditNote } from "./invoice-store";
import { refuseUnlessAdmin } from "../identity/admins-only";

const action = "credit_invoice";

async function creditableInvoice(transaction: Transaction, workspaceId: string, invoiceId: string) {
  const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
  if (invoice.status === "credited") throw new InvoiceCredited();
  if (invoice.status !== "finalised") throw new InvoiceNotCreditable();
  return invoice;
}

async function creditPreviewOf(transaction: Transaction, workspaceId: string, invoice: Identified<FinalisedInvoice>, today: string) {
  const number = await nextInvoiceNumber(transaction, workspaceId, today);
  const credit = {
    invoice: { id: invoice.id, number: invoice.number, invoiceDate: invoice.invoiceDate, client: invoice.client },
    number,
    date: today,
    total: creditNoteOf(invoice, number, today).totals.total,
  };
  return { credit, fingerprinted: { ...credit, status: invoice.status, invoiceContent: auditValuesOf(invoice) } };
}

async function credited(
  transaction: Transaction,
  actor: Actor,
  invoice: Identified<FinalisedInvoice>,
  render: RenderInvoicePdf,
  today: string,
  confirmNumber: (number: string) => void = () => undefined,
) {
  const { workspaceId } = actor;
  const number = await takeNextInvoiceNumber(transaction, workspaceId, today);
  confirmNumber(number);
  const creditNote = identified(creditNoteOf(invoice, number, today), randomUUID);
  const document = await documentOf(transaction, workspaceId, creditNote, today);
  const pdf = await storedPdfOf(render, document);
  const xml = storedXmlOf(document);
  await saveCreditNote(transaction, workspaceId, creditNote, pdf, xml);
  const lineIds = await recordCreditedTimeEntries(transaction, workspaceId, invoice.id);
  await releaseTimeEntriesAtTheirValidRate(transaction, actor, lineIds);
  await recordAudit(transaction, actor, {
    action: "invoice.credited",
    subjectId: invoice.id,
    before: { status: invoice.status, creditNote: null },
    after: {
      status: "credited",
      creditNote: { id: creditNote.id, number, invoiceDate: today, pdfSha256: pdf.sha256, xmlSha256: xml.sha256 },
      freedTimeEntryIds: invoice.lines.flatMap((line) => entriesOf(line).map((entry) => entry.id)),
    },
  });
  await recordAudit(transaction, actor, {
    action: "invoice.credit_note_created",
    subjectId: creditNote.id,
    before: null,
    after: {
      ...auditValuesOf(creditNote),
      status: creditNote.status,
      number,
      invoiceDate: creditNote.invoiceDate,
      dueDate: creditNote.dueDate,
      taxName: creditNote.taxName,
      nationalVat: creditNote.nationalVat,
      creditedInvoiceId: invoice.id,
      pdfSha256: pdf.sha256,
      xmlSha256: xml.sha256,
    },
  });
  return { ...document.invoice, eInvoice: eInvoiceOf(xml), eInvoiceFormat: xml.format, sellerContactMissing: sellerContactMissingFrom(document.seller) };
}

export function creditInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    credited(transaction, actor, await creditableInvoice(transaction, actor.workspaceId, invoiceId), render, today),
  );
}

export function previewInvoiceCredit(database: Database, actor: Actor, invoiceId: string, today = todayInUtc()) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await creditableInvoice(transaction, workspaceId, invoiceId);
    const { credit, fingerprinted } = await creditPreviewOf(transaction, workspaceId, invoice, today);
    const confirmation = await issueConfirmation(transaction, actor, { action, subjectId: invoice.id, preview: fingerprinted });
    return { credit, confirmation };
  });
}

export function creditConfirmedInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  code: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  refuseUnlessAdmin(actor, "invoices");
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const confirmation = await claimedConfirmation(transaction, actor, { action, subjectId: invoiceId, code });
    const invoice = await creditableInvoice(transaction, workspaceId, invoiceId);
    const { credit, fingerprinted } = await creditPreviewOf(transaction, workspaceId, invoice, today);
    confirmation.rejectIfChanged(fingerprinted);
    const confirmNumber = (number: string) => confirmation.rejectIfChanged({ ...fingerprinted, number });
    return { credit, creditNote: await credited(transaction, actor, invoice, render, today, confirmNumber) };
  });
}
