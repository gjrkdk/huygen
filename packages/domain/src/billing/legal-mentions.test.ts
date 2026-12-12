import { describe, expect, it } from "vitest";
import { taxMentionOf, taxNameOn } from "./tax";

const reason = "Medical care under article 11";

const mentions = {
  en: {
    reverse_charge: "Reverse charge",
    outside_scope: "Outside the scope of VAT",
    exempt: `Exempt from VAT: ${reason}`,
  },
  nl: {
    reverse_charge: "Btw verlegd",
    outside_scope: "Btw niet van toepassing",
    exempt: `Vrijgesteld van btw: ${reason}`,
  },
  de: {
    reverse_charge: "Steuerschuldnerschaft des Leistungsempfängers",
    outside_scope: "Nicht steuerbar",
    exempt: `Steuerfrei: ${reason}`,
  },
  fr: {
    reverse_charge: "Autoliquidation",
    outside_scope: "Hors du champ d'application de la TVA",
    exempt: `Exonéré de TVA : ${reason}`,
  },
} as const;

describe("the legal mention of a tax treatment", () => {
  describe.each(Object.entries(mentions))("in %s", (language, expected) => {
    const inLanguage = language as keyof typeof mentions;

    it("is the researched wording for reverse charge", () => {
      expect(taxMentionOf({ kind: "reverse_charge" }, inLanguage, "NL")).toBe(expected.reverse_charge);
    });

    it("is the researched wording outside the scope of VAT", () => {
      expect(taxMentionOf({ kind: "outside_scope" }, inLanguage, "NL")).toBe(expected.outside_scope);
    });

    it("puts the researched prefix before the exempt reason, which stays the user's text", () => {
      expect(taxMentionOf({ kind: "exempt", reason }, inLanguage, "NL")).toBe(expected.exempt);
    });

    it("is absent under the standard treatment", () => {
      expect(taxMentionOf({ kind: "standard" }, inLanguage, "NL")).toBeNull();
    });
  });
});

describe("the French mention outside the scope of VAT", () => {
  it("cites French law for a workspace in France", () => {
    expect(taxMentionOf({ kind: "outside_scope" }, "fr", "FR")).toBe("TVA non applicable, art. 259-1 du CGI");
  });

  it.each(["BE", "DE", null])("does not cite French law for a workspace in %s", (country) => {
    expect(taxMentionOf({ kind: "outside_scope" }, "fr", country)).toBe("Hors du champ d'application de la TVA");
  });

  it("leaves the other languages of a workspace in France alone", () => {
    expect(taxMentionOf({ kind: "outside_scope" }, "en", "FR")).toBe("Outside the scope of VAT");
  });
});

describe("the word for the tax on an invoice", () => {
  it.each([
    ["en", "VAT"],
    ["nl", "btw"],
    ["de", "USt."],
    ["fr", "TVA"],
  ] as const)("is the word of the invoice language in %s for a workspace in the EU", (language, word) => {
    expect(taxNameOn({ country: "NL", taxName: "Omzetbelasting" }, language)).toBe(word);
  });

  it.each(["en", "nl", "de", "fr"] as const)("is the workspace's own tax name in %s for a workspace outside the EU", (language) => {
    expect(taxNameOn({ country: "GB", taxName: "UK VAT" }, language)).toBe("UK VAT");
  });

  it("is the workspace's own tax name for a workspace without a country", () => {
    expect(taxNameOn({ country: null, taxName: "Sales tax" }, "de")).toBe("Sales tax");
  });
});
