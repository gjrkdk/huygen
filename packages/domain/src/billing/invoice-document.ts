import { createHash } from "node:crypto";
import type { Transaction } from "@huygen/db";
import { partiesAndDatesOf } from "./invoice-dates";
import type { RateOf } from "./national-vat";
import type { Invoice, InvoicePdf, InvoiceXml } from "./invoice-store";
import { eInvoiceFormatOf, eInvoiceXml, type EInvoiceDocument } from "./e-invoice-xml";

export type InvoiceDocument = Awaited<ReturnType<typeof documentOf>>;

export type RenderInvoicePdf = (document: InvoiceDocument) => Promise<Uint8Array<ArrayBuffer>>;

export async function documentOf<Shown extends Invoice>(
  transaction: Transaction,
  workspaceId: string,
  invoice: Shown,
  today: string,
  rateOf?: RateOf,
) {
  const { seller, client, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply, nationalVat } = await partiesAndDatesOf(
    transaction,
    workspaceId,
    invoice,
    today,
    rateOf,
  );
  return { invoice: { ...invoice, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply, nationalVat }, seller, client };
}

function sha256Of(content: Uint8Array) {
  return createHash("sha256").update(content).digest("hex");
}

export async function storedPdfOf(render: RenderInvoicePdf, document: InvoiceDocument): Promise<InvoicePdf> {
  const content = await render(document);
  return { content, sha256: sha256Of(content) };
}

export function storedXmlOf(document: EInvoiceDocument): InvoiceXml {
  const { format, rulesVersion } = eInvoiceFormatOf(document.seller.country);
  const content = new TextEncoder().encode(eInvoiceXml(document, format));
  return { content, sha256: sha256Of(content), format, rulesVersion };
}

export function eInvoiceOf({ sha256, format, rulesVersion }: InvoiceXml) {
  return { format, rulesVersion, sha256 };
}

export function sellerContactMissingFrom({ contactName, contactPhone, contactEmail }: EInvoiceDocument["seller"]) {
  return !(contactName && contactPhone && contactEmail);
}
