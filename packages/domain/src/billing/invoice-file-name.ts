import { dictionaries } from "./dictionary";
import type { Invoice } from "./invoice";

function safe(text: string) {
  return text.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
}

function documentWord(title: string) {
  return safe(title.split("{number}")[0] ?? "");
}

export function fileNameOf(invoice: Pick<Invoice, "status" | "number" | "period" | "language">, extension: "pdf" | "xml") {
  if (invoice.status === "draft") {
    return `draft-invoice-${invoice.period.from}-${invoice.period.to}.${extension}`;
  }
  const dictionary = dictionaries[invoice.language];
  const title = invoice.status === "credit_note" ? dictionary.creditNoteTitle : dictionary.invoiceTitle;
  return `${documentWord(title)}-${safe(invoice.number ?? "")}.${extension}`;
}
