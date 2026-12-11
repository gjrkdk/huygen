import { describe, expect, it } from "vitest";
import { taxTreatmentSentence, vatCheckNotice } from "../app/(signed-in)/clients/client-notices";

const reverseCharge = { kind: "reverse_charge" } as const;
const standard = { kind: "standard" } as const;

describe("taxTreatmentSentence", () => {
  it("says only that the treatment is fixed when it is the same as the suggested one", () => {
    expect(taxTreatmentSentence({ fixedTaxTreatment: reverseCharge, suggestedTaxTreatment: reverseCharge })).toBe(
      "Fixed tax treatment: Reverse charge. Drafts of this client follow it.",
    );
  });

  it("names the suggested treatment when the fixed one differs", () => {
    expect(taxTreatmentSentence({ fixedTaxTreatment: reverseCharge, suggestedTaxTreatment: standard })).toBe(
      "Fixed tax treatment: Reverse charge, instead of the suggested Standard. Drafts of this client follow it.",
    );
  });

  it("names the suggestion when nothing is fixed", () => {
    expect(taxTreatmentSentence({ fixedTaxTreatment: null, suggestedTaxTreatment: standard })).toBe(
      "Suggested tax treatment: Standard. Drafts of this client follow it.",
    );
  });
});

describe("vatCheckNotice", () => {
  it("explains why no check is made for a workspace outside the EU or without a country", () => {
    expect(vatCheckNotice(false)).toBe("VAT numbers are checked in VIES only for workspaces in the EU.");
  });

  it("has nothing to explain when VIES checks apply", () => {
    expect(vatCheckNotice(true)).toBeNull();
  });
});
