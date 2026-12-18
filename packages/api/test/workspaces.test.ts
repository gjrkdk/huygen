import { describe, expect, it } from "vitest";
import { api, cookieFrom, expectInvalidInput, get, invite, password, post, send, signUp, tokenSentTo, uniqueEmail, type Session } from "./api";
import { connect } from "./mcp-client";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function named(companyName: string) {
  return { companyName, defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30, invoiceEmailAddress: "office@example.com" };
}

async function ownerOf(companyName: string) {
  const signedUp = await signUp();
  expect((await send("PUT", "/v1/workspace/settings", named(companyName), signedUp.cookie)).status).toBe(200);
  return signedUp;
}

async function sessionOf(cookie: string) {
  return (await (await get("/v1/session", { cookie })).json()) as Session;
}

async function clientNames(cookie: string) {
  const { clients } = (await (await get("/v1/clients", { cookie })).json()) as { clients: { name: string }[] };
  return clients.map(({ name }) => name);
}

async function inTwoWorkspaces() {
  const own = await ownerOf("Own Studio");
  const other = await ownerOf("Other Agency");
  expect((await post("/v1/clients", { ...acme, name: "Client of Own" }, own.cookie)).status).toBe(201);
  expect((await post("/v1/clients", { ...acme, name: "Client of Other" }, other.cookie)).status).toBe(201);
  expect((await invite(other.cookie, own.email, "member")).status).toBe(201);
  const accepted = await post(`/v1/invitations/${tokenSentTo(own.email)}/accept`, {}, own.cookie);
  expect(accepted.status).toBe(200);
  return { own, other, cookie: own.cookie, joined: (await accepted.json()) as Session };
}

function switchTo(workspaceId: string, cookie: string) {
  return send("PUT", "/v1/session/workspace", { workspaceId }, cookie);
}

describe("POST /v1/invitations/{token}/accept", () => {
  it("adds the workspace to the signed in account and makes it current", async () => {
    const { own, other, cookie, joined } = await inTwoWorkspaces();

    expect(joined).toEqual({ user: own.session.user, workspaceId: other.session.workspaceId, role: "member" });
    expect(await sessionOf(cookie)).toEqual(joined);
  });

  it("refuses an account with another email address", async () => {
    const someone = await signUp();
    const other = await ownerOf("Other Agency");
    const address = uniqueEmail();
    await invite(other.cookie, address, "member");

    await expectInvalidInput(await post(`/v1/invitations/${tokenSentTo(address)}/accept`, {}, someone.cookie), {
      email: "This invitation is for another email address. Sign in with the address it was sent to.",
    });
  });
});

describe("POST /v1/invitations/{token}/sign-in", () => {
  it("signs a visitor with an account in and adds the workspace", async () => {
    const { email, session } = await signUp();
    const other = await ownerOf("Other Agency");
    await invite(other.cookie, email, "admin");

    const response = await post(`/v1/invitations/${tokenSentTo(email)}/sign-in`, { email, password });

    expect(response.status).toBe(200);
    const expected = { user: session.user, workspaceId: other.session.workspaceId, role: "admin" };
    expect(await response.json()).toEqual(expected);
    expect(await sessionOf(cookieFrom(response))).toEqual(expected);
  });

  it("refuses a wrong password", async () => {
    const { email } = await signUp();
    const other = await ownerOf("Other Agency");
    await invite(other.cookie, email, "member");

    const response = await post(`/v1/invitations/${tokenSentTo(email)}/sign-in`, { email, password: "wrong password" });

    expect(response.status).toBe(401);
  });
});

describe("GET /v1/workspaces and PUT /v1/session/workspace", () => {
  it("list the account's workspaces and switch the current one", async () => {
    const { own, other, cookie } = await inTwoWorkspaces();

    const listed = await get("/v1/workspaces", { cookie });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      workspaces: [
        { id: other.session.workspaceId, name: "Other Agency", role: "member", current: true },
        { id: own.session.workspaceId, name: "Own Studio", role: "owner", current: false },
      ],
    });

    const switched = await switchTo(own.session.workspaceId, cookie);
    expect(switched.status).toBe(200);
    expect(await switched.json()).toEqual(own.session);
    expect(await sessionOf(cookie)).toEqual(own.session);
  });

  it("keep the choice for the next sign in", async () => {
    const { own, cookie } = await inTwoWorkspaces();
    await switchTo(own.session.workspaceId, cookie);

    const signedIn = await post("/v1/sign-in", { email: own.email, password });

    expect(await signedIn.json()).toEqual(own.session);
  });

  it("refuse a workspace the account is not a member of", async () => {
    const { cookie } = await inTwoWorkspaces();
    const stranger = await signUp();

    const response = await switchTo(stranger.session.workspaceId, cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "You are not a member of this workspace." });
  });
});

describe("POST /v1/workspaces", () => {
  it("creates a workspace with the account as its owner and makes it current", async () => {
    const { own, cookie } = await inTwoWorkspaces();

    const response = await post("/v1/workspaces", { name: "Side Project" }, cookie);

    expect(response.status).toBe(201);
    const created = (await response.json()) as Session;
    expect(created).toEqual({ user: own.session.user, workspaceId: expect.any(String), role: "owner" });
    expect(await sessionOf(cookie)).toEqual(created);
    expect(await clientNames(cookie)).toEqual([]);
  });

  it("asks for a name", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await post("/v1/workspaces", { name: "" }, cookie), { name: "Enter a name for the workspace." });
  });
});

describe("a user in two workspaces", () => {
  it("sees nothing of one workspace in the other", async () => {
    const { own, cookie } = await inTwoWorkspaces();

    expect(await clientNames(cookie)).toEqual(["Client of Other"]);
    await switchTo(own.session.workspaceId, cookie);
    expect(await clientNames(cookie)).toEqual(["Client of Own"]);
  });

  it("keeps a connected MCP app bound to the workspace it was allowed for", async () => {
    const { own, cookie } = await inTwoWorkspaces();
    const { client } = await connect(cookie);

    await switchTo(own.session.workspaceId, cookie);
    const result = await client.callTool({ name: "list_clients", arguments: {} });

    expect((result.structuredContent as { clients: { name: string }[] }).clients.map(({ name }) => name)).toEqual(["Client of Other"]);
    const apps = (await (await api.request("/v1/connected-apps", { headers: { cookie } })).json()) as { apps: unknown[] };
    expect(apps).toEqual({ apps: [] });
  });

  it("binds an app allowed after switching to the workspace switched to", async () => {
    const { own, cookie } = await inTwoWorkspaces();
    await switchTo(own.session.workspaceId, cookie);

    const { client } = await connect(cookie);
    const result = await client.callTool({ name: "list_clients", arguments: {} });

    expect((result.structuredContent as { clients: { name: string }[] }).clients.map(({ name }) => name)).toEqual(["Client of Own"]);
  });
});

describe("DELETE /v1/workspace", () => {
  it("deletes the workspace for its owner, who lands where a user without it lands", async () => {
    const { own, other } = await inTwoWorkspaces();

    expect((await send("DELETE", "/v1/workspace", { name: "Other Agency" }, other.cookie)).status).toBe(204);

    expect(await sessionOf(other.cookie)).toEqual({ user: other.session.user, workspaceId: null, role: null });
    expect(await sessionOf(own.cookie)).toMatchObject({ workspaceId: own.session.workspaceId, role: "owner" });
    expect(await clientNames(own.cookie)).toEqual(["Client of Own"]);
  });

  it("refuses an admin and a member", async () => {
    const owner = await ownerOf("Gent Studio BV");
    for (const role of ["admin", "member"] as const) {
      const colleague = await signUp();
      await invite(owner.cookie, colleague.email, role);
      expect((await post(`/v1/invitations/${tokenSentTo(colleague.email)}/accept`, {}, colleague.cookie)).status).toBe(200);

      const refused = await send("DELETE", "/v1/workspace", { name: "Gent Studio BV" }, colleague.cookie);

      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({ error: "Only the owner deletes the workspace." });
    }
  });

  it("refuses a name that is not the workspace's", async () => {
    const owner = await ownerOf("Gent Studio BV");

    await expectInvalidInput(await send("DELETE", "/v1/workspace", { name: "Gent Studio" }, owner.cookie), {
      name: "Type the name of the workspace, Gent Studio BV, to delete it.",
    });
    expect(await sessionOf(owner.cookie)).toMatchObject({ workspaceId: owner.session.workspaceId });
  });
});
