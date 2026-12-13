import { inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { todayInUtc } from "../calendar-date";
import type { Actor } from "../identity/identity";
import { saveDraftAsItsClientHasIt } from "./follow-client";
import { withoutEcb } from "./exchange-rate";
import { existingDraft } from "./get-invoice";
import { finalised } from "./invoice";
import { validatedToday } from "./invoice-dates";
import { documentOf, eInvoiceOf, storedPdfOf, sellerContactMissingFrom, storedXmlOf, type RenderInvoicePdf } from "./invoice-document";
import { takeNextInvoiceNumber } from "./invoice-numbering";
import { ClientVatNumberMissing, NoExchangeRate } from "./invoice-errors";
import { currenciesToAsk, fixedRateIn, storableNationalVat, validatedManualRate, vatToConvert, type ManualRate } from "./national-vat";
import { saveFinalisedInvoice } from "./invoice-store";

export function finaliseInvoice(
  database: Database,
  actor: Actor,
  invoiceId: string,
  render: RenderInvoicePdf,
  today = todayInUtc(),
  fetchReferenceRates = withoutEcb,
  manualRate: ManualRate = {},
) {
  validatedToday(today);
  const { workspaceId } = actor;
  return inWorkspace(database, workspaceId, async (transaction) => {
    const validManualRate = validatedManualRate(manualRate);
    const stored = await existingDraft(transaction, workspaceId, invoiceId);
    const draft = await saveDraftAsItsClientHasIt(transaction, actor, stored);
    const { invoice: dated, seller, client } = await documentOf(transaction, workspaceId, draft, today, fixedRateIn(transaction, fetchReferenceRates, validManualRate));
    if (dated.taxTreatment.kind === "reverse_charge" && !client.vatNumber) throw new ClientVatNumberMissing();
    const conversion = vatToConvert(dated, seller.country);
    if (conversion && !dated.nationalVat) throw new NoExchangeRate(currenciesToAsk(conversion));
    storableNationalVat(dated.nationalVat);
    const number = await takeNextInvoiceNumber(transaction, workspaceId, dated.datesThatApply.invoiceDate);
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
  });
}
