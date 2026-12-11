import { createHash } from "node:crypto";
import type { Transaction } from "@huygen/db";
import { partiesAndDatesOf } from "./invoice-dates";
import type { Invoice, InvoicePdf } from "./invoice-store";

export type InvoiceDocument = Awaited<ReturnType<typeof documentOf>>;

export type RenderInvoicePdf = (document: InvoiceDocument) => Promise<Uint8Array<ArrayBuffer>>;

export async function documentOf<Shown extends Invoice>(transaction: Transaction, workspaceId: string, invoice: Shown, today: string) {
  const { seller, client, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply } = await partiesAndDatesOf(
    transaction,
    workspaceId,
    invoice,
    today,
  );
  return { invoice: { ...invoice, taxName, taxMention, vatNumbers, paymentTermDays, datesThatApply }, seller, client };
}

export async function storedPdfOf(render: RenderInvoicePdf, document: InvoiceDocument): Promise<InvoicePdf> {
  const content = await render(document);
  return { content, sha256: createHash("sha256").update(content).digest("hex") };
}
