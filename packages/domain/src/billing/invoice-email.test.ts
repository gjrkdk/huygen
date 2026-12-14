import { describe, expect, it } from "vitest";
import { invoiceEmailContent } from "./invoice-email";

const invoice = {
  kind: "invoice" as const,
  number: "2026-0001",
  total: { amount: 121000, currency: "EUR" },
  dueDate: "2026-12-31",
  workspaceName: "Gent Studio BV",
};

describe("invoiceEmailContent", () => {
  it("writes an invoice in English with its number, total and due date", () => {
    expect(invoiceEmailContent({ ...invoice, language: "en", extraLine: null })).toEqual({
      subject: "Invoice 2026-0001 from Gent Studio BV",
      text: [
        "Hello,",
        "",
        "Please find attached invoice 2026-0001 for €1,210.00, due on 31 December 2026.",
        "",
        "Kind regards,",
        "Gent Studio BV",
      ].join("\n"),
    });
  });

  it("writes an invoice in Dutch, German and French", () => {
    const written = (language: "nl" | "de" | "fr") => invoiceEmailContent({ ...invoice, language, extraLine: null });

    expect(written("nl")).toEqual({
      subject: "Factuur 2026-0001 van Gent Studio BV",
      text: "Beste,\n\nIn de bijlage vindt u factuur 2026-0001 van €\u00a01.210,00, te betalen uiterlijk 31 december 2026.\n\nMet vriendelijke groet,\nGent Studio BV",
    });
    expect(written("de")).toEqual({
      subject: "Rechnung 2026-0001 von Gent Studio BV",
      text: "Guten Tag,\n\nanbei erhalten Sie die Rechnung 2026-0001 über 1.210,00\u00a0€, fällig am 31. Dezember 2026.\n\nMit freundlichen Grüßen\nGent Studio BV",
    });
    expect(written("fr")).toEqual({
      subject: "Facture 2026-0001 de Gent Studio BV",
      text: "Bonjour,\n\nVeuillez trouver ci-joint la facture 2026-0001 d'un montant de 1 210,00\u00a0€, à régler au plus tard le 31 décembre 2026.\n\nCordialement,\nGent Studio BV",
    });
  });

  it("writes a credit note in its own wording in each language, naming the invoice it credits", () => {
    const creditNote = {
      kind: "credit_note" as const,
      number: "2026-0002",
      creditedNumber: "2026-0001",
      total: { amount: -121000, currency: "EUR" },
      workspaceName: "Gent Studio BV",
      extraLine: null,
    };
    const written = (language: "en" | "nl" | "de" | "fr") => invoiceEmailContent({ ...creditNote, language });

    expect(written("en")).toEqual({
      subject: "Credit note 2026-0002 from Gent Studio BV",
      text: "Hello,\n\nPlease find attached credit note 2026-0002 for -€1,210.00, which credits invoice 2026-0001.\n\nKind regards,\nGent Studio BV",
    });
    expect(written("nl").subject).toBe("Creditnota 2026-0002 van Gent Studio BV");
    expect(written("nl").text).toContain("In de bijlage vindt u creditnota 2026-0002 van €\u00a0-1.210,00, die factuur 2026-0001 crediteert.");
    expect(written("de").subject).toBe("Rechnungskorrektur 2026-0002 von Gent Studio BV");
    expect(written("de").text).toContain("anbei erhalten Sie die Rechnungskorrektur 2026-0002 über -1.210,00\u00a0€ zur Rechnung 2026-0001.");
    expect(written("fr").subject).toBe("Avoir 2026-0002 de Gent Studio BV");
    expect(written("fr").text).toContain("Veuillez trouver ci-joint l'avoir 2026-0002 d'un montant de -1 210,00\u00a0€, qui annule la facture 2026-0001.");
  });

  it("puts the extra line in its own paragraph before the closing", () => {
    const { text } = invoiceEmailContent({ ...invoice, language: "en", extraLine: "This covers the November work." });

    expect(text).toContain("due on 31 December 2026.\n\nThis covers the November work.\n\nKind regards,");
  });

  it("writes a currency without decimals in the invoice language", () => {
    const { text } = invoiceEmailContent({ ...invoice, total: { amount: 150000, currency: "JPY" }, language: "en", extraLine: null });

    expect(text).toContain("for JP¥150,000, due on");
  });

  it("leaves the workspace out of the subject and the closing when it has no name", () => {
    expect(invoiceEmailContent({ ...invoice, workspaceName: null, language: "de", extraLine: null })).toEqual({
      subject: "Rechnung 2026-0001",
      text: "Guten Tag,\n\nanbei erhalten Sie die Rechnung 2026-0001 über 1.210,00\u00a0€, fällig am 31. Dezember 2026.\n\nMit freundlichen Grüßen",
    });
  });
});
