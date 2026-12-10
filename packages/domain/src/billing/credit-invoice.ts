import { createHash, randomUUID } from "node:crypto";
import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { releaseTimeEntriesAtTheirValidRate } from "../tracking/invoiceable-time";
import { existingInvoice } from "./get-invoice";
import { creditNoteOf } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, type RenderInvoicePdf } from "./invoice-document";
import { InvoiceCredited, InvoiceNotCreditable } from "./invoice-errors";
import { takeNextInvoiceNumber } from "./invoice-numbering";
import { recordCreditedTimeEntries, saveCreditNote } from "./invoice-store";

export function creditInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
) {
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const invoice = await existingInvoice(transaction, workspaceId, invoiceId, { forUpdate: true });
    if (invoice.status === "credited") throw new InvoiceCredited();
    if (invoice.status !== "finalised") throw new InvoiceNotCreditable();
    const number = await takeNextInvoiceNumber(transaction, workspaceId, today);
    const creditNote = { ...creditNoteOf(invoice, number, today), id: randomUUID() };
    const document = await documentOf(transaction, workspaceId, creditNote, today);
    const content = await render(document);
    const sha256 = createHash("sha256").update(content).digest("hex");
    await saveCreditNote(transaction, workspaceId, creditNote, { content, sha256 });
    const lineIds = await recordCreditedTimeEntries(transaction, workspaceId, invoice.id);
    await releaseTimeEntriesAtTheirValidRate(transaction, actor, lineIds);
    await recordAudit(transaction, actor, {
      action: "invoice.credited",
      subjectId: invoice.id,
      before: { status: invoice.status, creditNote: null },
      after: {
        status: "credited",
        creditNote: { id: creditNote.id, number, invoiceDate: today, pdfSha256: sha256 },
        freedTimeEntryIds: invoice.lines.flatMap((line) => line.entries.map((entry) => entry.id)),
      },
    });
    return document.invoice;
  });
}
