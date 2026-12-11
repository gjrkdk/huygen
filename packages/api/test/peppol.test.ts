import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { apiWithoutPeppol, expectInvalidInput, get, peppol, post, send, signUp } from "./api";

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

const antwerp = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE" };

async function workspaceInGhent() {
  const { cookie } = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  return cookie;
}

async function draftFor(cookie: string, client: Record<string, unknown>) {
  const { id: clientId } = (await (await post("/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (
    await post("/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)
  ).json()) as { id: string };
  await post("/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const draft = (await (
    await post("/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)
  ).json()) as { id: string };
  return draft.id;
}

async function finalisedInvoiceFor(cookie: string, client: Record<string, unknown>) {
  const draftId = await draftFor(cookie, client);
  expect((await post(`/v1/invoices/${draftId}/finalise?today=2026-12-01`, {}, cookie)).status).toBe(200);
  return draftId;
}

describe("/v1/workspace/peppol-connection", () => {
  it("shows a workspace that is not connected, and that Peppol is available", async () => {
    const cookie = await workspaceInGhent();

    const response = await get("/v1/workspace/peppol-connection", { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: true, status: "not_connected", verificationUrl: null });
  });

  it("connects the workspace, shows the verification link, and shows it verified once the provider verified it", async () => {
    const cookie = await workspaceInGhent();

    const connected = await post("/v1/workspace/peppol-connection", {}, cookie);

    expect(connected.status).toBe(200);
    const body = (await connected.json()) as { verificationUrl: string };
    expect(body).toEqual({ available: true, status: "pending", verificationUrl: expect.stringMatching(/^https:\/\//) });
    const companyId = body.verificationUrl.split("/").at(-1)!;
    peppol.verify(companyId);
    expect(await (await get("/v1/workspace/peppol-connection", { cookie })).json()).toEqual({
      available: true,
      status: "verified",
      verificationUrl: null,
    });
  });

  it("asks for the details a registration needs", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await post("/v1/workspace/peppol-connection", {}, cookie), {
      companyName: "Fill in the company name before connecting to Peppol.",
      street: "Fill in the street before connecting to Peppol.",
      postalCode: "Fill in the postal code before connecting to Peppol.",
      city: "Fill in the city before connecting to Peppol.",
      country: "Choose the country before connecting to Peppol.",
      peppolIdentifier: "Fill in the Peppol identifier before connecting to Peppol.",
    });
  });

  it("says Peppol is not available on a server without a provider, and refuses to connect", async () => {
    const cookie = await workspaceInGhent();

    const shown = await apiWithoutPeppol.request("/v1/workspace/peppol-connection", { headers: { cookie } });
    const connected = await apiWithoutPeppol.request("/v1/workspace/peppol-connection", { method: "POST", headers: { cookie } });

    expect(await shown.json()).toEqual({ available: false, status: "not_connected", verificationUrl: null });
    expect(connected.status).toBe(404);
    expect(await connected.json()).toEqual({ error: "Peppol is not set up on this server." });
  });

  it("finalises an invoice on a server without a provider", async () => {
    const cookie = await workspaceInGhent();
    const draftId = await draftFor(cookie, antwerp);

    const finalised = await apiWithoutPeppol.request(`/v1/invoices/${draftId}/finalise?today=2026-12-01`, {
      method: "POST",
      headers: { cookie },
    });

    expect(finalised.status).toBe(200);
  });

  it("needs a session", async () => {
    expect((await get("/v1/workspace/peppol-connection")).status).toBe(401);
  });
});

describe("/v1/invoices/{id}/peppol-recipient", () => {
  it("says whether the client of an invoice can receive on Peppol", async () => {
    const cookie = await workspaceInGhent();
    const enterpriseNumber = `0${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
    const onPeppol = await finalisedInvoiceFor(cookie, { ...antwerp, vatNumber: `BE${enterpriseNumber}` });
    const notOnPeppol = await finalisedInvoiceFor(cookie, { ...antwerp, vatNumber: "BE0999999999" });
    const withoutIdentifier = await finalisedInvoiceFor(cookie, antwerp);
    peppol.addParticipant({ scheme: "0208", value: enterpriseNumber });

    const results = await Promise.all(
      [onPeppol, notOnPeppol, withoutIdentifier].map(async (id) =>
        (await get(`/v1/invoices/${id}/peppol-recipient`, { cookie })).json(),
      ),
    );

    expect(results).toEqual([
      { status: "can_receive", identifier: { scheme: "0208", value: enterpriseNumber } },
      { status: "not_on_peppol", identifier: { scheme: "0208", value: "0999999999" } },
      { status: "no_identifier", identifier: null },
    ]);
  });

  it("does not find an invoice of another workspace, or any invoice without a provider", async () => {
    const cookie = await workspaceInGhent();
    const invoiceId = await finalisedInvoiceFor(cookie, antwerp);
    const stranger = await workspaceInGhent();

    const elsewhere = await get(`/v1/invoices/${invoiceId}/peppol-recipient`, { cookie: stranger });
    const missing = await get(`/v1/invoices/${randomUUID()}/peppol-recipient`, { cookie });
    const withoutProvider = await apiWithoutPeppol.request(`/v1/invoices/${invoiceId}/peppol-recipient`, { headers: { cookie } });

    expect(elsewhere.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(withoutProvider.status).toBe(404);
    expect(await withoutProvider.json()).toEqual({ error: "Peppol is not set up on this server." });
  });
});
