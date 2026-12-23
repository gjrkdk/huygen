import { createDatabase, fakeBillingPort } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createApi, stripeConfigurationFrom } from "../src/index";
import { finishedSession, timeZone, today } from "./agent-reports";
import { cookieFrom, email, password, sharedDatabaseOptions, tokenSentTo, uniqueEmail } from "./api";
import { connect } from "./mcp-client";

const stripe = stripeConfigurationFrom({
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
});

const billing = fakeBillingPort();
const app = createApi({ ...sharedDatabaseOptions, checkVat: async () => ({ outcome: "unavailable" }), emailTransport: email, stripe, billing });
const appWithoutBilling = createApi({ ...sharedDatabaseOptions, checkVat: async () => ({ outcome: "unavailable" }), emailTransport: email });

const database = createDatabase(inject("databaseUrl"));
afterAll(() => database.$client.end());

const acme = { name: "Acme", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

const readOnlyForTheOwner =
  "This workspace is read only: it has 2 members, and the free plan has one, the owner. To make changes again, upgrade on the plan page in the settings, or remove members.";

function send(on: typeof app, method: string, path: string, body: unknown, cookie: string) {
  return on.request(path, { method, headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
}

function endFreeAccessOf(workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    await sql`update workspaces set free_access_until = now() - interval '1 day' where id = ${workspaceId}`;
  });
}

async function readOnlyWorkspace(on = app) {
  const signedUp = await send(on, "POST", "/v1/sign-up", { name: "Ada Lovelace", email: uniqueEmail(), password }, "");
  const owner = cookieFrom(signedUp);
  const { workspaceId } = (await signedUp.json()) as { workspaceId: string };
  const client = await send(on, "POST", "/v1/clients", acme, owner);
  expect(client.status).toBe(201);
  const { id: clientId } = (await client.json()) as { id: string };
  const project = await send(on, "POST", "/v1/projects", { clientId, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, owner);
  expect(project.status).toBe(201);
  const { id: projectId } = (await project.json()) as { id: string };
  const address = uniqueEmail();
  expect((await send(on, "POST", "/v1/team/invitations", { email: address, role: "member" }, owner)).status).toBe(201);
  const joined = await send(on, "POST", `/v1/invitations/${tokenSentTo(address)}/sign-up`, { name: "Grace Hopper", email: address, password }, "");
  expect(joined.status).toBe(201);
  const member = (await joined.json()) as { user: { id: string } };
  await endFreeAccessOf(workspaceId);
  return { owner, member: cookieFrom(joined), memberId: member.user.id, projectId };
}

describe("a read only workspace in the REST API", () => {
  it("refuses a change with 402, naming the limit", async () => {
    const { owner } = await readOnlyWorkspace();

    const response = await send(app, "POST", "/v1/clients", { ...acme, name: "Globex" }, owner);

    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: readOnlyForTheOwner, readOnly: true, excesses: [{ limit: "members", count: 2 }], canUpgrade: true });
  });

  it("keeps reading working", async () => {
    const { member } = await readOnlyWorkspace();

    const response = await app.request("/v1/clients", { headers: { cookie: member } });

    expect(response.status).toBe(200);
  });

  it("tells every member that the workspace is read only and why", async () => {
    const { owner, member } = await readOnlyWorkspace();

    expect(await (await app.request("/v1/workspace/read-only", { headers: { cookie: member } })).json()).toEqual({
      readOnly: true,
      excesses: [{ limit: "members", count: 2 }],
      canUpgrade: false,
    });
    expect(await (await app.request("/v1/workspace/read-only", { headers: { cookie: owner } })).json()).toMatchObject({ canUpgrade: true });
  });

  it("works again once the owner removes the member", async () => {
    const { owner, memberId } = await readOnlyWorkspace();

    expect((await send(app, "DELETE", `/v1/team/members/${memberId}`, {}, owner)).status).toBe(204);

    expect((await send(app, "POST", "/v1/clients", { ...acme, name: "Globex" }, owner)).status).toBe(201);
    expect(await (await app.request("/v1/workspace/read-only", { headers: { cookie: owner } })).json()).toEqual({
      readOnly: false,
      excesses: [],
      canUpgrade: true,
    });
  });

  it("lets the owner start paying", async () => {
    const { owner } = await readOnlyWorkspace();

    const response = await send(app, "POST", "/v1/workspace/plan/checkout", { interval: "month" }, owner);

    expect(response.status).toBe(200);
    expect(billing.lastCheckout()).toMatchObject({ interval: "month", quantity: 2 });
  });

  it("is never read only without billing", async () => {
    const { owner } = await readOnlyWorkspace(appWithoutBilling);

    expect((await send(appWithoutBilling, "POST", "/v1/clients", { ...acme, name: "Globex" }, owner)).status).toBe(201);
    expect(await (await appWithoutBilling.request("/v1/workspace/read-only", { headers: { cookie: owner } })).json()).toMatchObject({ readOnly: false });
  });
});

describe("a read only workspace in MCP", () => {
  it("refuses a writing tool with the message and keeps the reading tools working", async () => {
    const { owner } = await readOnlyWorkspace();
    const { client } = await connect(owner, "full", app);

    expect(await client.callTool({ name: "create_client", arguments: { ...acme, name: "Globex" } })).toEqual({
      isError: true,
      content: [{ type: "text", text: readOnlyForTheOwner }],
    });
    expect(await client.callTool({ name: "list_clients", arguments: {} })).not.toHaveProperty("isError", true);
  });

  it("refuses to book an agent session as it refuses to log time", async () => {
    const { owner, projectId } = await readOnlyWorkspace();
    await finishedSession(owner, 1);
    const { client } = await connect(owner, "full", app);
    const listed = await client.callTool({ name: "list_agent_sessions", arguments: { date: today(), timeZone } });
    const [{ date, sessions }] = (listed.structuredContent as { days: [{ date: string; sessions: [{ id: string }] }] }).days;
    const refusal = { isError: true, content: [{ type: "text", text: readOnlyForTheOwner }] };

    expect(await client.callTool({ name: "log_time", arguments: { projectId, date, duration: "1:00" } })).toEqual(refusal);
    expect(await client.callTool({ name: "book_agent_session", arguments: { sessionId: sessions[0].id, date, timeZone, projectId } })).toEqual(refusal);
  });
});
