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
    outside_scope: "TVA non applicable, art. 259-1 du CGI",
    exempt: `Exonéré de TVA : ${reason}`,
  },
} as const;

describe("the legal mention of a tax treatment", () => {
  describe.each(Object.entries(mentions))("in %s", (language, expected) => {
    const inLanguage = language as keyof typeof mentions;

    it("is the researched wording for reverse charge", () => {
      expect(taxMentionOf({ kind: "reverse_charge" }, inLanguage)).toBe(expected.reverse_charge);
    });

    it("is the researched wording outside the scope of VAT", () => {
      expect(taxMentionOf({ kind: "outside_scope" }, inLanguage)).toBe(expected.outside_scope);
    });

    it("puts the researched prefix before the exempt reason, which stays the user's text", () => {
      expect(taxMentionOf({ kind: "exempt", reason }, inLanguage)).toBe(expected.exempt);
    });

    it("is absent under the standard treatment", () => {
      expect(taxMentionOf({ kind: "standard" }, inLanguage)).toBeNull();
    });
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
