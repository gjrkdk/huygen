import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { api, apiWithoutPeppol, apiWithoutWebhook, peppol, post, send, signUp, webhookSecret } from "./api";

const ghent = {
  companyName: "Gent Studio BV",
  street: "Veldstraat 1",
  postalCode: "9000",
  city: "Gent",
  country: "BE",
  vatNumber: "BE0123456749",
  defaultVatRate: "21",
  taxName: "BTW",
  paymentTermDays: 30,
};

async function connectedWorkspace() {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const connected = (await (await post("/v1/workspace/peppol-connection", {}, cookie)).json()) as { verificationUrl: string };
  return { cookie, companyId: connected.verificationUrl.split("/").at(-1)! };
}

function signatureOf(body: string, secret = webhookSecret) {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

function deliver(body: string, headers: Record<string, string>, target = api) {
  return target.request("/webhooks/recommand", { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
}

function verificationEvent(companyId: string) {
  return JSON.stringify({ eventType: "company.verification", companyId, teamId: "team_1", status: "verified" });
}

describe("POST /webhooks/recommand", () => {
  it("picks up a verification the provider reports in a signed call", async () => {
    const { cookie, companyId } = await connectedWorkspace();
    peppol.verify(companyId);
    const body = verificationEvent(companyId);

    const response = await deliver(body, { "x-signature": signatureOf(body) });

    expect(response.status).toBe(200);
    expect(await (await storedConnection(cookie)).json()).toMatchObject({ status: "verified" });
  });

  it("rejects a call without a signature and changes nothing", async () => {
    const { cookie, companyId } = await connectedWorkspace();
    peppol.verify(companyId);

    const response = await deliver(verificationEvent(companyId), {});

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "The signature of this call is not valid." });
    expect(await (await storedConnection(cookie)).json()).toMatchObject({ status: "pending" });
  });

  it("rejects a call signed with another secret, or whose body was changed after signing", async () => {
    const { cookie, companyId } = await connectedWorkspace();
    peppol.verify(companyId);
    const body = verificationEvent(companyId);

    expect((await deliver(body, { "x-signature": signatureOf(body, "another secret") })).status).toBe(401);
    expect((await deliver(`${body} `, { "x-signature": signatureOf(body) })).status).toBe(401);
    expect((await deliver(body, { "x-signature": "sha256=" })).status).toBe(401);
    expect(await (await storedConnection(cookie)).json()).toMatchObject({ status: "pending" });
  });

  it("accepts a signed event it has no use for", async () => {
    const body = JSON.stringify({ eventType: "document.received", documentId: "doc_1", companyId: "c_1", teamId: "team_1" });

    expect((await deliver(body, { "x-signature": signatureOf(body) })).status).toBe(200);
  });

  it("refuses a signed call whose body is not an event", async () => {
    const body = "not json";

    expect((await deliver(body, { "x-signature": signatureOf(body) })).status).toBe(400);
  });

  it("asks the provider to try again later when the provider cannot be read", async () => {
    const { companyId } = await connectedWorkspace();
    const body = verificationEvent(companyId);
    peppol.failWith(new Error("timeout"));
    try {
      expect((await deliver(body, { "x-signature": signatureOf(body) })).status).toBe(503);
    } finally {
      peppol.failWith(null);
    }
  });

  it("does not exist on a server without Peppol", async () => {
    const body = verificationEvent("c_1");

    expect((await deliver(body, { "x-signature": signatureOf(body) }, apiWithoutPeppol)).status).toBe(404);
  });

  it("does not exist on a server with Peppol but without a webhook secret", async () => {
    const { companyId } = await connectedWorkspace();
    peppol.verify(companyId);
    const body = verificationEvent(companyId);

    expect((await deliver(body, { "x-signature": signatureOf(body) }, apiWithoutWebhook)).status).toBe(404);
  });
});

function storedConnection(cookie: string) {
  return apiWithoutPeppol.request("/v1/workspace/peppol-connection", { headers: { cookie } });
}
