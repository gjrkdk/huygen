import { describe, expect, it } from "vitest";
import { peppolTransportFrom } from "../src/peppol-configuration";

describe("peppolTransportFrom", () => {
  it("gives no transport without configuration", () => {
    expect(peppolTransportFrom({})).toBeNull();
  });

  it("gives the fake with the participants and verification it is told", async () => {
    const transport = peppolTransportFrom({
      PEPPOL_TRANSPORT: "fake",
      PEPPOL_FAKE_PARTICIPANTS: "0208:0987654321, 0106:12345678",
      PEPPOL_FAKE_VERIFIED_AFTER_READS: "1",
    })!;

    expect(await transport.lookUpParticipant({ scheme: "0208", value: "0987654321" })).toEqual({ canReceive: true });
    expect(await transport.lookUpParticipant({ scheme: "0106", value: "12345678" })).toEqual({ canReceive: true });
    expect(await transport.lookUpParticipant({ scheme: "0208", value: "0123456749" })).toEqual({ canReceive: false });
    const { companyId } = await transport.registerSender({
      name: "Gent Studio BV",
      street: "Veldstraat 1",
      postalCode: "9000",
      city: "Gent",
      country: "BE",
      vatNumber: null,
      companyRegistrationNumber: null,
      peppolIdentifier: { scheme: "0208", value: "0123456749" },
    });
    expect(await transport.readVerification(companyId)).toEqual({ status: "verified", verificationUrl: null });
  });

  it("refuses a transport it does not know", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "recommand" })).toThrow(
      'PEPPOL_TRANSPORT is "recommand"; leave it out, or set it to "fake" for development and tests.',
    );
  });

  it("refuses a participant that is not a scheme and a value", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "fake", PEPPOL_FAKE_PARTICIPANTS: "0987654321" })).toThrow(
      'PEPPOL_FAKE_PARTICIPANTS needs identifiers as scheme:value separated by commas, such as 0208:0123456749.',
    );
  });
});
