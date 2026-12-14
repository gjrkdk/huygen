import type { Invoice } from "./invoice";

export function fileNameOf(invoice: Pick<Invoice, "status" | "number" | "period">, extension: "pdf" | "xml") {
  switch (invoice.status) {
    case "draft":
      return `draft-invoice-${invoice.period.from}-${invoice.period.to}.${extension}`;
    case "credit_note":
      return `credit-note-${invoice.number}.${extension}`;
    default:
      return `invoice-${invoice.number}.${extension}`;
  }
}
