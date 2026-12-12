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

  it("gives the fake that delivers a document after the reads it is told", async () => {
    const transport = peppolTransportFrom({ PEPPOL_TRANSPORT: "fake", PEPPOL_FAKE_DELIVERED_AFTER_READS: "2" })!;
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
    const { documentId } = await transport.sendDocument({
      companyId,
      recipient: { scheme: "0208", value: "0987654394" },
      xml: new TextEncoder().encode("<Invoice/>"),
    });

    expect(await transport.readDocumentStatus(documentId)).toEqual({ status: "sending" });
    expect(await transport.readDocumentStatus(documentId)).toEqual({ status: "delivered" });
  });

  it("refuses a number of reads that is not a whole number from 1", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "fake", PEPPOL_FAKE_DELIVERED_AFTER_READS: "0" })).toThrow(
      "PEPPOL_FAKE_DELIVERED_AFTER_READS needs a whole number from 1.",
    );
  });

  it("gives the Recommand adapter with the API key and secret", async () => {
    const requests: { url: string; authorization: string | null }[] = [];
    const transport = peppolTransportFrom(
      { PEPPOL_TRANSPORT: "recommand", RECOMMAND_API_KEY: "key_test", RECOMMAND_API_SECRET: "secret_test" },
      (async (url: string, init: RequestInit) => {
        requests.push({ url, authorization: new Headers(init.headers).get("authorization") });
        return new Response(JSON.stringify({ success: true, isValid: true }));
      }) as unknown as typeof fetch,
    )!;

    expect(await transport.lookUpParticipant({ scheme: "0208", value: "1012081766" })).toEqual({ canReceive: true });
    expect(requests).toEqual([
      { url: "https://app.recommand.eu/api/v1/verify", authorization: `Basic ${Buffer.from("key_test:secret_test").toString("base64")}` },
    ]);
  });

  it("sends to another Recommand address when it is given one", async () => {
    const requests: string[] = [];
    const transport = peppolTransportFrom(
      { PEPPOL_TRANSPORT: "recommand", RECOMMAND_API_KEY: "key", RECOMMAND_API_SECRET: "secret", RECOMMAND_URL: "http://localhost:3199/" },
      (async (url: string) => {
        requests.push(url);
        return new Response(JSON.stringify({ success: true, isValid: false }));
      }) as unknown as typeof fetch,
    )!;

    await transport.lookUpParticipant({ scheme: "0208", value: "1012081766" });

    expect(requests).toEqual(["http://localhost:3199/api/v1/verify"]);
  });

  it("refuses Recommand without its API key and secret", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "recommand", RECOMMAND_API_KEY: "key" })).toThrow(
      "PEPPOL_TRANSPORT is recommand, so RECOMMAND_API_KEY and RECOMMAND_API_SECRET need to be set.",
    );
  });

  it("refuses a transport it does not know", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "storecove" })).toThrow(
      'PEPPOL_TRANSPORT is "storecove"; leave it out, set it to "recommand", or to "fake" for development and tests.',
    );
  });

  it("refuses a participant that is not a scheme and a value", () => {
    expect(() => peppolTransportFrom({ PEPPOL_TRANSPORT: "fake", PEPPOL_FAKE_PARTICIPANTS: "0987654321" })).toThrow(
      'PEPPOL_FAKE_PARTICIPANTS needs identifiers as scheme:value separated by commas, such as 0208:0123456749.',
    );
  });
});
