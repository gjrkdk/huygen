import type { Invoice } from "./invoice";

export const sendAction = "send_invoice";

export type SendableInvoice = Exclude<Invoice, { status: "draft" }>;

export interface InvoiceToSend {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  client: { id: string; name: string };
  total: { amount: number; currency: string };
}

export function invoiceToSendOf(invoice: SendableInvoice): InvoiceToSend {
  return {
    id: invoice.id,
    kind: invoice.status === "credit_note" ? "credit_note" : "invoice",
    number: invoice.number,
    client: invoice.client,
    total: invoice.totals.total,
  };
}
