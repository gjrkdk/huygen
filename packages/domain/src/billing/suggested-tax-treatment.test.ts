import { describe, expect, it } from "vitest";
import { suggestedTaxTreatment } from "./tax";

describe("the suggested tax treatment of a client", () => {
  it.each([
    ["a client in the workspace's own country", "NL", "NL", true, "standard"],
    ["a client in the workspace's own country without a VAT number", "NL", "NL", false, "standard"],
    ["a client in another EU country with a VAT number", "NL", "DE", true, "reverse_charge"],
    ["a client in another EU country without a VAT number", "NL", "DE", false, "standard"],
    ["a client in a country outside the EU with a VAT number", "NL", "US", true, "outside_scope"],
    ["a client in a country outside the EU without a VAT number", "NL", "GB", false, "outside_scope"],
    ["a workspace without a country, client in the EU", null, "DE", true, "standard"],
    ["a workspace outside the EU, client in the EU", "US", "DE", true, "standard"],
    ["a workspace outside the EU, client outside the EU", "GB", "US", false, "standard"],
  ] as const)("%s (%s to %s, VAT number %s) gives %s", (_, workspaceCountry, clientCountry, hasVatNumber, kind) => {
    expect(suggestedTaxTreatment({ workspaceCountry, clientCountry, hasVatNumber })).toEqual({ kind });
  });
});
