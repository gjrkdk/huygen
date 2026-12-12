import { describe, expect, it } from "vitest";
import { peppolBlockReason, peppolRecipientLookupApplies } from "../app/(signed-in)/invoices/[id]/peppol-block-reason";

const peppolInvoice = { format: "peppol-bis-3" };
const identifier = { scheme: "0208", value: "0987654321" };

describe("peppolBlockReason", () => {
  it("says a credited invoice is not sent and points to its credit note, even when everything else is in order", () => {
    expect(peppolBlockReason(true, false, true, peppolInvoice, identifier)).toBe(
      "This invoice is credited, so it is not sent over Peppol. Send its credit note instead.",
    );
  });

  it("gives no reason for an invoice that is not credited and ready to send", () => {
    expect(peppolBlockReason(false, false, true, peppolInvoice, identifier)).toBeNull();
  });

  it("says a credited invoice with a send history cannot be sent again, without suggesting it was never sent", () => {
    const reason = peppolBlockReason(true, true, true, peppolInvoice, identifier);
    expect(reason).toBe("This invoice is credited, so it cannot be sent again over Peppol. Send its credit note instead.");
    expect(reason).not.toContain("not sent");
  });
});

describe("peppolRecipientLookupApplies", () => {
  it("looks up the recipient of a finalised invoice with a Peppol e-invoice", () => {
    expect(peppolRecipientLookupApplies(false, "peppol-bis-3")).toBe(true);
  });

  it("does not look up the recipient of an XRechnung", () => {
    expect(peppolRecipientLookupApplies(false, "xrechnung-3")).toBe(false);
  });

  it("does not look up the recipient of a draft", () => {
    expect(peppolRecipientLookupApplies(true, "peppol-bis-3")).toBe(false);
  });
});
