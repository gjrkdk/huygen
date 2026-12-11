import { describe, expect, it } from "vitest";
import { recommandTransport } from "../src/recommand";

interface Call {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

function recommandAnswering(...answers: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    calls.push({
      method: init.method ?? "GET",
      url,
      authorization: headers.get("authorization"),
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    const answer = answers.shift();
    if (!answer) throw new Error(`No answer left for ${url}`);
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  const transport = recommandTransport({ apiKey: "key_test", apiSecret: "secret_test", fetch: fetchImplementation });
  return { transport, calls };
}

const basic = `Basic ${Buffer.from("key_test:secret_test").toString("base64")}`;

describe("recommandTransport", () => {
  it("looks up a participant on Peppol with the API key", async () => {
    const recommand = recommandAnswering({ body: { success: true, isValid: true } }, { body: { success: true, isValid: false } });

    expect(await recommand.transport.lookUpParticipant({ scheme: "0208", value: "1012081766" })).toEqual({ canReceive: true });
    expect(await recommand.transport.lookUpParticipant({ scheme: "0208", value: "0123456749" })).toEqual({ canReceive: false });
    expect(recommand.calls[0]).toEqual({
      method: "POST",
      url: "https://app.recommand.eu/api/v1/verify",
      authorization: basic,
      body: { peppolAddress: "0208:1012081766" },
    });
  });

  it("registers a sender to send only, never to receive, and gives its verification link", async () => {
    const recommand = recommandAnswering(
      {
        body: {
          success: true,
          company: { id: "c_1", isSmpRecipient: false, isVerified: false },
          verificationUrl: "https://app.recommand.eu/company-verification/cvl_1/verify",
        },
      },
      { body: { success: true, identifiers: [{ scheme: "0208", identifier: "0123456749" }, { scheme: "9925", identifier: "be0123456749" }] } },
    );

    const registered = await recommand.transport.registerSender({
      name: "Gent Studio BV",
      street: "Veldstraat 1",
      postalCode: "9000",
      city: "Gent",
      country: "BE",
      vatNumber: "BE0123456749",
      companyRegistrationNumber: null,
      peppolIdentifier: { scheme: "0208", value: "0123456749" },
    });

    expect(registered).toEqual({
      companyId: "c_1",
      status: "pending",
      verificationUrl: "https://app.recommand.eu/company-verification/cvl_1/verify",
    });
    expect(recommand.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      {
        method: "POST",
        url: "https://app.recommand.eu/api/v1/companies",
        body: {
          name: "Gent Studio BV",
          address: "Veldstraat 1",
          postalCode: "9000",
          city: "Gent",
          country: "BE",
          vatNumber: "BE0123456749",
          enterpriseNumber: null,
          isSmpRecipient: false,
        },
      },
      { method: "GET", url: "https://app.recommand.eu/api/v1/companies/c_1/identifiers", body: undefined },
    ]);
  });

  it("adds the sender's Peppol identifier when Recommand did not derive it", async () => {
    const recommand = recommandAnswering(
      { body: { success: true, company: { id: "c_2", isVerified: false }, verificationUrl: "https://verify.example/c_2" } },
      { body: { success: true, identifiers: [{ scheme: "0106", identifier: "12345678" }] } },
      { body: { success: true, identifier: { scheme: "9944", identifier: "NL123456789B01" } } },
    );

    await recommand.transport.registerSender({
      name: "Amsterdam Studio BV",
      street: "Damrak 1",
      postalCode: "1012 LG",
      city: "Amsterdam",
      country: "NL",
      vatNumber: "NL123456789B01",
      companyRegistrationNumber: "12345678",
      peppolIdentifier: { scheme: "9944", value: "nl123456789b01" },
    });

    expect(recommand.calls[0]!.body).toMatchObject({ vatNumber: "NL123456789B01", enterpriseNumber: "12345678" });
    expect(recommand.calls[2]).toMatchObject({
      method: "POST",
      url: "https://app.recommand.eu/api/v1/companies/c_2/identifiers",
      body: { scheme: "9944", identifier: "nl123456789b01" },
    });
  });

  it("reads a verified company as verified", async () => {
    const recommand = recommandAnswering({ body: { success: true, company: { id: "c_1", isVerified: true } } });

    expect(await recommand.transport.readVerification("c_1")).toEqual({ status: "verified", verificationUrl: null });
    expect(recommand.calls.map(({ method, url }) => `${method} ${url}`)).toEqual(["GET https://app.recommand.eu/api/v1/companies/c_1"]);
  });

  it("reads a company that is not verified as pending, with a verification link to continue", async () => {
    const recommand = recommandAnswering(
      { body: { success: true, company: { id: "c_1", isVerified: false } } },
      { body: { success: true, verificationUrl: "https://app.recommand.eu/company-verification/cvl_2/verify" } },
    );

    expect(await recommand.transport.readVerification("c_1")).toEqual({
      status: "pending",
      verificationUrl: "https://app.recommand.eu/company-verification/cvl_2/verify",
    });
    expect(recommand.calls[1]).toMatchObject({ method: "POST", url: "https://app.recommand.eu/api/v1/companies/c_1/verify" });
  });

  it("sends the stored UBL bytes as they are, as raw XML with its Peppol document type", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>\n  <cbc:Note>Café, 1 &amp; 2</cbc:Note>\n</Invoice>\n`;
    const recommand = recommandAnswering({ body: { success: true, id: "doc_1", sentOverPeppol: true, deliveryStatus: "pending" } });

    const sent = await recommand.transport.sendDocument({
      companyId: "c_1",
      recipient: { scheme: "0208", value: "1012081766" },
      xml: new TextEncoder().encode(xml),
    });

    expect(sent).toEqual({ documentId: "doc_1" });
    expect(recommand.calls[0]).toEqual({
      method: "POST",
      url: "https://app.recommand.eu/api/v1/c_1/send",
      authorization: basic,
      body: {
        recipient: "0208:1012081766",
        documentType: "xml",
        doctypeId:
          "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice##urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0::2.1",
        document: xml,
      },
    });
  });

  it("gives a credit note the credit note document type", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID></CreditNote>`;
    const recommand = recommandAnswering({ body: { success: true, id: "doc_2" } });

    await recommand.transport.sendDocument({ companyId: "c_1", recipient: { scheme: "0208", value: "1012081766" }, xml: new TextEncoder().encode(xml) });

    expect(recommand.calls[0]!.body).toMatchObject({
      doctypeId:
        "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2::CreditNote##urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0::2.1",
    });
  });

  it("refuses to send bytes that are not a UBL invoice or credit note, without calling Recommand", async () => {
    const recommand = recommandAnswering();

    await expect(
      recommand.transport.sendDocument({ companyId: "c_1", recipient: { scheme: "0208", value: "1012081766" }, xml: new TextEncoder().encode("<Order/>") }),
    ).rejects.toThrow("The document is not a UBL invoice or credit note with a CustomizationID.");
    expect(recommand.calls).toEqual([]);
  });

  it("reads a document that is still on its way as sending, and a confirmed one as delivered", async () => {
    const recommand = recommandAnswering(
      { body: { success: true, document: { id: "doc_1", deliveryStatus: "pending", deliveries: [] } } },
      { body: { success: true, document: { id: "doc_1", deliveryStatus: null, deliveries: [] } } },
      { body: { success: true, document: { id: "doc_1", deliveryStatus: "delivered", deliveries: [] } } },
    );

    expect(await recommand.transport.readDocumentStatus("doc_1")).toEqual({ status: "sending" });
    expect(await recommand.transport.readDocumentStatus("doc_1")).toEqual({ status: "sending" });
    expect(await recommand.transport.readDocumentStatus("doc_1")).toEqual({ status: "delivered" });
    expect(recommand.calls[0]).toMatchObject({ method: "GET", url: "https://app.recommand.eu/api/v1/documents/doc_1" });
  });

  it("reads a failed document with the reasons its deliveries failed", async () => {
    const recommand = recommandAnswering({
      body: {
        success: true,
        document: {
          id: "doc_1",
          deliveryStatus: "failed",
          deliveries: [
            { channel: "peppol", status: "failed", failure: { category: "validation", message: "[BR-CO-15] Totals do not add up", providerCode: null } },
            { channel: "peppol", status: "failed", failure: { category: "recipient_not_found", message: null, providerCode: null } },
          ],
        },
      },
    });

    expect(await recommand.transport.readDocumentStatus("doc_1")).toEqual({
      status: "failed",
      reason: "[BR-CO-15] Totals do not add up; recipient_not_found",
    });
  });

  it("fails with Recommand's reason, and without the key or secret, when Recommand refuses a call", async () => {
    const recommand = recommandAnswering({ status: 401, body: { success: false, errors: { root: ["Invalid API key"] } } });

    const failure = await recommand.transport.lookUpParticipant({ scheme: "0208", value: "1012081766" }).catch((error: Error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("Recommand refused POST /verify with status 401: Invalid API key");
    expect(JSON.stringify(failure) + String((failure as Error).stack)).not.toMatch(/key_test|secret_test|S2V5X3Rlc3/);
  });
});
