import { describe, expect, it } from "vitest";
import { peppolBlockReason } from "../app/(signed-in)/invoices/[id]/peppol-block-reason";

const peppolInvoice = { format: "peppol-bis-3" };
const identifier = { scheme: "0208", value: "0987654321" };

describe("peppolBlockReason", () => {
  it("says a credited invoice is not sent and points to its credit note, even when everything else is in order", () => {
    expect(peppolBlockReason(true, true, peppolInvoice, identifier)).toBe(
      "This invoice is credited, so it is not sent over Peppol. Send its credit note instead.",
    );
  });

  it("gives no reason for an invoice that is not credited and ready to send", () => {
    expect(peppolBlockReason(false, true, peppolInvoice, identifier)).toBeNull();
  });
});
