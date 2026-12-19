import { createDatabase } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createApi, freeAccessDaysFrom, stripeConfigurationFrom } from "../src/index";
import { cookieFrom, email, password, peppol, sharedDatabaseOptions, uniqueEmail } from "./api";
import { connect } from "./mcp-client";

const stripe = stripeConfigurationFrom({
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
});

const acme = { name: "Acme", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

function apiOnThe(plan: "free plan" | "paid plan" | "server without billing") {
  return createApi({
    ...sharedDatabaseOptions,
    checkVat: async () => ({ outcome: "unavailable" }),
    emailTransport: email,
    peppolTransport: peppol,
    stripe: plan === "server without billing" ? null : stripe,
    freeAccessDays: plan === "paid plan" ? 30 : 0,
  });
}

const database = createDatabase(inject("databaseUrl"));
afterAll(() => database.$client.end());

async function signedUpOn(app: ReturnType<typeof apiOnThe>) {
  const response = await app.request("/v1/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ada Lovelace", email: uniqueEmail(), password }),
  });
  expect(response.status).toBe(201);
  const { workspaceId } = (await response.json()) as { workspaceId: string };
  return { cookie: cookieFrom(response), workspaceId };
}

async function ownerOf(app: ReturnType<typeof apiOnThe>) {
  return (await signedUpOn(app)).cookie;
}

function endFreeAccessOf(workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    await sql`update workspaces set free_access_until = now() - interval '1 day' where id = ${workspaceId}`;
  });
}

function send(app: ReturnType<typeof apiOnThe>, method: string, path: string, body: unknown, cookie: string) {
  return app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
}

function post(app: ReturnType<typeof apiOnThe>, path: string, body: unknown, cookie: string) {
  return send(app, "POST", path, body, cookie);
}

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

async function verifiedOnPeppol(app: ReturnType<typeof apiOnThe>, cookie: string) {
  expect((await send(app, "PUT", "/v1/workspace/settings", ghent, cookie)).status).toBe(200);
  const connected = (await (await post(app, "/v1/workspace/peppol-connection", {}, cookie)).json()) as { verificationUrl: string };
  peppol.verify(connected.verificationUrl.split("/").at(-1)!);
  expect(await (await app.request("/v1/workspace/peppol-connection", { headers: { cookie } })).json()).toMatchObject({ status: "verified" });
}

async function finalisedInvoiceOnPeppol(app: ReturnType<typeof apiOnThe>, cookie: string) {
  const enterpriseNumber = `0${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  peppol.addParticipant({ scheme: "0208", value: enterpriseNumber });
  const client = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber: `BE${enterpriseNumber}` };
  const { id: clientId } = (await (await post(app, "/v1/clients", client, cookie)).json()) as { id: string };
  const project = (await (await post(app, "/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } }, cookie)).json()) as {
    id: string;
  };
  await post(app, "/v1/time-entries", { projectId: project.id, date: "2026-11-03", duration: "2:00" }, cookie);
  const { id } = (await (await post(app, "/v1/invoices?today=2026-12-01", { clientId, from: "2026-11-01", to: "2026-11-30" }, cookie)).json()) as { id: string };
  expect((await post(app, `/v1/invoices/${id}/finalise?today=2026-12-01`, {}, cookie)).status).toBe(200);
  return id;
}

const twoNewClients = ["Date,Client,Project,Hours", "2026-11-02,Acme,Website,1", "2026-11-03,Globex,App,1"].join("\n");
const importMapping = { date: "Date", client: "Client", project: "Project", duration: "Hours" };

async function stagedImportOfTwoNewClients(app: ReturnType<typeof apiOnThe>, cookie: string) {
  expect((await send(app, "PUT", "/v1/workspace/settings", { ...ghent, country: "NL", vatNumber: null }, cookie)).status).toBe(200);
  const staged = await post(app, "/v1/imports/csv", { file: twoNewClients, tool: "Timely", mapping: importMapping }, cookie);
  expect(staged.status).toBe(201);
  return ((await staged.json()) as { id: string }).id;
}

const peppolRefusal = "The free plan does not send invoices over Peppol. Sending over Peppol needs the paid plan: upgrade on the plan page in the settings.";
const clientRefusal = "The free plan has at most 2 clients. Adding another client needs the paid plan: upgrade on the plan page in the settings.";

async function addClients(app: ReturnType<typeof apiOnThe>, cookie: string, count: number) {
  const statuses = [];
  for (let index = 0; index < count; index++) statuses.push((await post(app, "/v1/clients", { ...acme, name: `Client ${index + 1}` }, cookie)).status);
  return statuses;
}

describe("the limits of the free plan in the REST API", () => {
  it("refuses a third client with 402, naming the limit", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);

    expect(await addClients(app, cookie, 2)).toEqual([201, 201]);
    const response = await post(app, "/v1/clients", acme, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({
      error: "The free plan has at most 2 clients. Adding another client needs the paid plan: upgrade on the plan page in the settings.",
      limit: "clients",
      canUpgrade: true,
    });
  });

  it("refuses inviting a colleague with 402", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);

    const response = await post(app, "/v1/team/invitations", { email: uniqueEmail(), role: "member" }, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ limit: "members" });
  });

  it("refuses sending over Peppol with 402, and sends nothing", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);
    await verifiedOnPeppol(app, cookie);
    const invoiceId = await finalisedInvoiceOnPeppol(app, cookie);
    const sentBefore = peppol.sentDocuments().length;

    const response = await post(app, `/v1/invoices/${invoiceId}/peppol-sending`, {}, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: peppolRefusal, limit: "peppol", canUpgrade: true });
    expect(peppol.sentDocuments()).toHaveLength(sentBefore);
  });

  it("refuses confirming an import that would bring the workspace above 2 clients with 402", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);
    expect(await addClients(app, cookie, 1)).toEqual([201]);
    const importId = await stagedImportOfTwoNewClients(app, cookie);

    const response = await post(app, `/v1/imports/${importId}/confirm`, {}, cookie);

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ limit: "clients" });
    expect(((await (await app.request("/v1/clients", { headers: { cookie } })).json()) as { clients: unknown[] }).clients).toHaveLength(1);
  });

  it("applies no limit on the paid plan or without billing", async () => {
    for (const plan of ["paid plan", "server without billing"] as const) {
      const app = apiOnThe(plan);
      const cookie = await ownerOf(app);

      expect(await addClients(app, cookie, 3)).toEqual([201, 201, 201]);
      expect((await post(app, "/v1/team/invitations", { email: uniqueEmail(), role: "member" }, cookie)).status).toBe(201);
      const importId = await stagedImportOfTwoNewClients(app, cookie);
      expect((await post(app, `/v1/imports/${importId}/confirm`, {}, cookie)).status).toBe(200);
      await verifiedOnPeppol(app, cookie);
      const invoiceId = await finalisedInvoiceOnPeppol(app, cookie);
      expect((await post(app, `/v1/invoices/${invoiceId}/peppol-sending`, {}, cookie)).status).toBe(200);
    }
  });
});

describe("the limits of the free plan in MCP", () => {
  it("refuses create_client for a third client with the message of the limit", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);
    expect(await addClients(app, cookie, 2)).toEqual([201, 201]);
    const { client } = await connect(cookie, "full", app);

    const result = await client.callTool({ name: "create_client", arguments: acme });

    expect(result).toEqual({ isError: true, content: [{ type: "text", text: clientRefusal }] });
  });

  it("refuses send_invoice over Peppol, in the preview, with the message of the limit", async () => {
    const app = apiOnThe("free plan");
    const cookie = await ownerOf(app);
    await verifiedOnPeppol(app, cookie);
    const invoiceId = await finalisedInvoiceOnPeppol(app, cookie);
    const { client } = await connect(cookie, "full", app);

    const result = await client.callTool({ name: "send_invoice", arguments: { invoiceId, via: "peppol" } });

    expect(result).toEqual({ isError: true, content: [{ type: "text", text: peppolRefusal }] });
  });

  it("refuses the confirmed send_invoice over Peppol once the workspace is on the free plan, and sends nothing", async () => {
    const app = apiOnThe("paid plan");
    const { cookie, workspaceId } = await signedUpOn(app);
    await verifiedOnPeppol(app, cookie);
    const invoiceId = await finalisedInvoiceOnPeppol(app, cookie);
    const { client } = await connect(cookie, "full", app);
    const preview = (await client.callTool({ name: "send_invoice", arguments: { invoiceId, via: "peppol" } })) as {
      structuredContent: { confirmation: { code: string } };
    };
    await endFreeAccessOf(workspaceId);
    const sentBefore = peppol.sentDocuments().length;

    const result = await client.callTool({
      name: "send_invoice",
      arguments: { invoiceId, via: "peppol", confirmationCode: preview.structuredContent.confirmation.code },
    });

    expect(result).toEqual({ isError: true, content: [{ type: "text", text: peppolRefusal }] });
    expect(peppol.sentDocuments()).toHaveLength(sentBefore);
  });

  it("creates a third client and sends over Peppol on the paid plan", async () => {
    const app = apiOnThe("paid plan");
    const cookie = await ownerOf(app);
    expect(await addClients(app, cookie, 2)).toEqual([201, 201]);
    await verifiedOnPeppol(app, cookie);
    const invoiceId = await finalisedInvoiceOnPeppol(app, cookie);
    const { client } = await connect(cookie, "full", app);

    expect(await client.callTool({ name: "create_client", arguments: acme })).not.toHaveProperty("isError", true);
    expect(await client.callTool({ name: "send_invoice", arguments: { invoiceId, via: "peppol" } })).not.toHaveProperty("isError", true);
  });
});

describe("FREE_ACCESS_DAYS", () => {
  it("is 30 days when left out", () => {
    expect(freeAccessDaysFrom({})).toBe(30);
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: " " })).toBe(30);
  });

  it("takes a whole number of 0 or more", () => {
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: "0" })).toBe(0);
    expect(freeAccessDaysFrom({ FREE_ACCESS_DAYS: "14" })).toBe(14);
  });

  it("refuses anything else", () => {
    expect(() => freeAccessDaysFrom({ FREE_ACCESS_DAYS: "-1" })).toThrow(
      'FREE_ACCESS_DAYS is "-1"; leave it out for 30, or set it to a whole number of 0 or more.',
    );
    expect(() => freeAccessDaysFrom({ FREE_ACCESS_DAYS: "two weeks" })).toThrow('FREE_ACCESS_DAYS is "two weeks"');
  });
});
