import { formattedMoney } from "../currency";
import { fill } from "./dictionary";
import type { Language } from "./language";
import { locales } from "./locales";

interface Wording {
  invoiceSubject: string;
  creditNoteSubject: string;
  fromWorkspace: string;
  greeting: string;
  invoiceText: string;
  creditNoteText: string;
  closing: string;
}

const wordings: Record<Language, Wording> = {
  en: {
    invoiceSubject: "Invoice {number}{fromWorkspace}",
    creditNoteSubject: "Credit note {number}{fromWorkspace}",
    fromWorkspace: " from {workspace}",
    greeting: "Hello,",
    invoiceText: "Please find attached invoice {number} for {total}, due on {dueDate}.",
    creditNoteText: "Please find attached credit note {number} for {total}, which credits invoice {creditedNumber}.",
    closing: "Kind regards,",
  },
  nl: {
    invoiceSubject: "Factuur {number}{fromWorkspace}",
    creditNoteSubject: "Creditnota {number}{fromWorkspace}",
    fromWorkspace: " van {workspace}",
    greeting: "Beste,",
    invoiceText: "In de bijlage vindt u factuur {number} van {total}, te betalen uiterlijk {dueDate}.",
    creditNoteText: "In de bijlage vindt u creditnota {number} van {total}, die factuur {creditedNumber} crediteert.",
    closing: "Met vriendelijke groet,",
  },
  de: {
    invoiceSubject: "Rechnung {number}{fromWorkspace}",
    creditNoteSubject: "Rechnungskorrektur {number}{fromWorkspace}",
    fromWorkspace: " von {workspace}",
    greeting: "Guten Tag,",
    invoiceText: "anbei erhalten Sie die Rechnung {number} über {total}, fällig am {dueDate}.",
    creditNoteText: "anbei erhalten Sie die Rechnungskorrektur {number} über {total} zur Rechnung {creditedNumber}.",
    closing: "Mit freundlichen Grüßen",
  },
  fr: {
    invoiceSubject: "Facture {number}{fromWorkspace}",
    creditNoteSubject: "Avoir {number}{fromWorkspace}",
    fromWorkspace: " de {workspace}",
    greeting: "Bonjour,",
    invoiceText: "Veuillez trouver ci-joint la facture {number} d'un montant de {total}, à régler au plus tard le {dueDate}.",
    creditNoteText: "Veuillez trouver ci-joint l'avoir {number} d'un montant de {total}, qui annule la facture {creditedNumber}.",
    closing: "Cordialement,",
  },
};

export type InvoiceEmailSubject =
  | { kind: "invoice"; number: string; dueDate: string }
  | { kind: "credit_note"; number: string; creditedNumber: string };

export type InvoiceEmailWordingInput = InvoiceEmailSubject & {
  language: Language;
  total: { amount: number; currency: string };
  workspaceName: string | null;
  extraLine: string | null;
};

const narrowSpaces = /\u202f/g;

function longDate(language: Language, date: string) {
  const format = new Intl.DateTimeFormat(locales[language], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return format.format(new Date(`${date}T00:00:00Z`));
}

export function invoiceEmailContent(input: InvoiceEmailWordingInput) {
  const wording = wordings[input.language];
  const values = {
    number: input.number,
    fromWorkspace: input.workspaceName ? fill(wording.fromWorkspace, { workspace: input.workspaceName }) : "",
    total: formattedMoney(locales[input.language], input.total).replace(narrowSpaces, " "),
    dueDate: input.kind === "invoice" ? longDate(input.language, input.dueDate) : "",
    creditedNumber: input.kind === "credit_note" ? input.creditedNumber : "",
  };
  const isInvoice = input.kind === "invoice";
  const paragraphs = [
    wording.greeting,
    fill(isInvoice ? wording.invoiceText : wording.creditNoteText, values),
    ...(input.extraLine ? [input.extraLine] : []),
    [wording.closing, ...(input.workspaceName ? [input.workspaceName] : [])].join("\n"),
  ];
  return {
    subject: fill(isInvoice ? wording.invoiceSubject : wording.creditNoteSubject, values),
    text: paragraphs.join("\n\n"),
  };
}
