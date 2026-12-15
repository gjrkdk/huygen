import { describe, expect, it } from "vitest";
import { fileNameOf } from "./invoice-file-name";

const period = { from: "2026-11-01", to: "2026-11-30" };

describe("fileNameOf", () => {
  it.each([
    ["en", "Invoice-2026-0004.pdf", "Credit-note-2026-0005.pdf"],
    ["nl", "Factuur-2026-0004.pdf", "Creditnota-2026-0005.pdf"],
    ["de", "Rechnung-2026-0004.pdf", "Rechnungskorrektur-2026-0005.pdf"],
    ["fr", "Facture-2026-0004.pdf", "Avoir-2026-0005.pdf"],
  ] as const)("names an invoice and a credit note in %s", (language, invoiceName, creditNoteName) => {
    expect(fileNameOf({ status: "finalised", number: "2026-0004", period, language }, "pdf")).toBe(invoiceName);
    expect(fileNameOf({ status: "credit_note", number: "2026-0005", period, language }, "pdf")).toBe(creditNoteName);
  });

  it("uses the extension asked for", () => {
    expect(fileNameOf({ status: "finalised", number: "2026-0004", period, language: "nl" }, "xml")).toBe("Factuur-2026-0004.xml");
  });

  it("keeps only characters that are safe in a file name", () => {
    expect(fileNameOf({ status: "finalised", number: "A/2026 0004", period, language: "en" }, "pdf")).toBe("Invoice-A-2026-0004.pdf");
  });
});
