import { describe, expect, it } from "vitest";
import { currencyChangeSentence, taxTreatmentSentence, vatCheckNotice } from "../app/(signed-in)/clients/client-notices";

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

describe("currencyChangeSentence", () => {
  it("lists how many rates, unbilled time entries and drafts change with the currency", () => {
    expect(currencyChangeSentence("USD", "GBP", { rates: 2, unbilledTimeEntries: 1, drafts: 3 })).toBe(
      "Change the currency to GBP? 2 rates, 1 unbilled time entry and 3 open drafts change to GBP with the same numbers: nothing is converted.",
    );
  });

  it("warns that the numbers are rounded when the new currency has fewer decimals", () => {
    expect(currencyChangeSentence("USD", "JPY", { rates: 1, unbilledTimeEntries: 0, drafts: 0 })).toBe(
      "Change the currency to JPY? 1 rate, 0 unbilled time entries and 0 open drafts change to JPY with the same numbers, rounded to whole JPY: nothing is converted.",
    );
  });

  it("says when nothing else changes", () => {
    expect(currencyChangeSentence("EUR", "USD", { rates: 0, unbilledTimeEntries: 0, drafts: 0 })).toBe(
      "Change the currency to USD? No rates, unbilled time entries or open drafts change with it.",
    );
  });
});
