import { describe, expect, it } from "vitest";
import { peppolBlockReason, peppolSectionsOf } from "../app/(signed-in)/invoices/[id]/peppol-block-reason";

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

describe("peppolSectionsOf", () => {
  it("shows the recipient and the sending of a finalised invoice with a Peppol e-invoice when Peppol is available", () => {
    expect(peppolSectionsOf(false, true, "peppol-bis-3")).toEqual({ recipient: true, sending: true });
  });

  it("shows no Peppol section at all when the server has no Peppol transport", () => {
    expect(peppolSectionsOf(false, false, "peppol-bis-3")).toEqual({ recipient: false, sending: false });
  });

  it("shows the sending of an XRechnung, to say why it is not sent, but does not look up its recipient", () => {
    expect(peppolSectionsOf(false, true, "xrechnung-3")).toEqual({ recipient: false, sending: true });
  });

  it("shows no Peppol section for a draft", () => {
    expect(peppolSectionsOf(true, true, "peppol-bis-3")).toEqual({ recipient: false, sending: false });
  });
});
