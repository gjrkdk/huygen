import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { createDatabase } from "@huygen/domain";
import { InMemoryTransport, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { accessBoundServer } from "../src/mcp";
import { afterAll, describe, expect, inject, it } from "vitest";
import { api, expectInvalidInput, post, send, signUp } from "./api";

const origin = "http://localhost:3000";

function call(path: string, init?: RequestInit) {
  return api.fetch(new Request(`${origin}${path}`, init));
}

describe("discovery", () => {
  it("answers an unauthenticated call with the challenge that points to the protected resource metadata", async () => {
    const response = await call("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("follows the address the app is reached at, without a setting", async () => {
    const response = await api.fetch(
      new Request("http://localhost:3000/.well-known/oauth-protected-resource/mcp", {
        headers: { "x-forwarded-host": "huygen.example.com", "x-forwarded-proto": "https" },
      }),
    );

    expect(await response.json()).toMatchObject({
      resource: "https://huygen.example.com/mcp",
      authorization_servers: ["https://huygen.example.com/api/auth"],
    });
  });

  it("refuses a token Huygen did not issue", async () => {
    const response = await call("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer not-a-token-from-huygen",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

    expect(response.status).toBe(401);
  });

  it("names the app's own authorization server in the protected resource metadata", async () => {
    const response = await call("/.well-known/oauth-protected-resource/mcp");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: `${origin}/mcp`,
      authorization_servers: [`${origin}/api/auth`],
    });
  });

  it("lets a client find where to register, authorize and get a token", async () => {
    const response = await call("/.well-known/oauth-authorization-server/api/auth");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      issuer: `${origin}/api/auth`,
      authorization_endpoint: `${origin}/api/auth/oauth2/authorize`,
      token_endpoint: `${origin}/api/auth/oauth2/token`,
      registration_endpoint: `${origin}/api/auth/oauth2/register`,
      code_challenge_methods_supported: ["S256"],
    });
  });
});

const fetchInProcess = async (input: string | URL | Request, init?: RequestInit) => api.fetch(new Request(input, init));

const redirectUrl = "http://127.0.0.1:33418/callback";

function memoryProvider(): OAuthClientProvider & { authorizationUrl?: URL } {
  let information: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let verifier = "";
  let discovery: OAuthDiscoveryState | undefined;
  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Test Agent",
      client_uri: "https://agent.example",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    clientInformation: () => information,
    saveClientInformation: (saved) => {
      information = saved;
    },
    tokens: () => tokens,
    saveTokens: (saved) => {
      tokens = saved;
    },
    invalidateCredentials: (scope) => {
      if (scope === "tokens" || scope === "all") tokens = undefined;
    },
    redirectToAuthorization(url) {
      this.authorizationUrl = url;
    },
    saveCodeVerifier: (saved) => {
      verifier = saved;
    },
    codeVerifier: () => verifier,
    saveDiscoveryState: (saved) => {
      discovery = saved;
    },
    discoveryState: () => discovery,
  };
}

function transportFor(provider: OAuthClientProvider) {
  return new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: provider, fetch: fetchInProcess });
}

async function startConnecting() {
  const provider = memoryProvider();
  const transport = transportFor(provider);
  await expect(new Client({ name: "test-agent", version: "1.0.0" }).connect(transport)).rejects.toThrow(UnauthorizedError);
  return { provider, transport, authorizationUrl: provider.authorizationUrl! };
}

async function consentPageFor(authorizationUrl: URL, cookie: string) {
  const response = await api.fetch(new Request(authorizationUrl, { headers: { cookie }, redirect: "manual" }));
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location")!, origin);
  expect(location.pathname).toBe("/oauth/consent");
  return location;
}

type Access = "full" | "read_only";

function decide(consentPage: URL, cookie: string, decision: { allow: false } | { allow: true; access?: Access }) {
  return call("/v1/oauth/consent", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ query: consentPage.search.slice(1), ...decision }),
  });
}

async function allow(consentPage: URL, cookie: string, access: Access = "full") {
  const response = await decide(consentPage, cookie, { allow: true, access });
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return new URL(redirectTo);
}

async function connect(cookie: string, access: Access = "full") {
  const { provider, transport, authorizationUrl } = await startConnecting();
  const callback = await allow(await consentPageFor(authorizationUrl, cookie), cookie, access);
  await transport.finishAuth(callback.searchParams);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(transportFor(provider));
  return { client, provider };
}

function claimsOf(accessToken: string) {
  return JSON.parse(Buffer.from(accessToken.split(".")[1]!, "base64url").toString()) as Record<string, unknown>;
}

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

describe("connecting an MCP client", () => {
  it("shows the app that asks and the workspace on the consent page", async () => {
    const { cookie } = await signUp();
    const settings = { companyName: "Studio Huygens", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
    expect((await send("PUT", "/v1/workspace/settings", settings, cookie)).status).toBe(200);
    const { authorizationUrl } = await startConnecting();
    const consentPage = await consentPageFor(authorizationUrl, cookie);

    const response = await call(`/v1/oauth/consent?client_id=${consentPage.searchParams.get("client_id")}`, {
      headers: { cookie },
    });

    expect(await response.json()).toEqual({
      app: { name: "Test Agent", uri: "https://agent.example" },
      workspace: { name: "Studio Huygens" },
    });
  });

  it("gives the client a token for the user who allowed it and that one workspace", async () => {
    const { cookie, session } = await signUp();

    const { provider } = await connect(cookie);

    const claims = claimsOf((await provider.tokens())!.access_token);
    expect(claims).toMatchObject({
      sub: session.user.id,
      workspace_id: session.workspaceId,
    });
    expect(claims.aud).toContain(`${origin}/mcp`);
  });

  it("sends a user who is not signed in to sign in first, and back to the request after", async () => {
    const { authorizationUrl } = await startConnecting();

    const authorize = await api.fetch(new Request(authorizationUrl, { redirect: "manual" }));
    const signInPage = new URL(authorize.headers.get("location")!, origin);
    expect(signInPage.pathname).toBe("/oauth/sign-in");
    const signIn = await call(`${signInPage.pathname}${signInPage.search}`, { redirect: "manual" });
    const next = new URL(signIn.headers.get("location")!, origin);

    expect(next.pathname).toBe("/sign-in");
    const backTo = new URL(next.searchParams.get("next")!, origin);
    expect(backTo.pathname).toBe("/api/auth/oauth2/authorize");
    expect(backTo.searchParams.get("client_id")).toBe(authorizationUrl.searchParams.get("client_id"));
    expect(backTo.searchParams.get("code_challenge")).toBe(authorizationUrl.searchParams.get("code_challenge"));
    expect(backTo.searchParams.has("sig")).toBe(false);
    const { cookie } = await signUp();
    await consentPageFor(backTo, cookie);
  });

  it("tells the user when Huygen does not know the app", async () => {
    const { cookie } = await signUp();

    const response = await call("/v1/oauth/consent?client_id=an-app-that-never-registered", { headers: { cookie } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "This app is not known to Huygen. Start connecting it again from the app." });
  });

  it("refuses a consent request that was changed after Huygen signed it", async () => {
    const { cookie } = await signUp();
    const { authorizationUrl } = await startConnecting();
    const consentPage = await consentPageFor(authorizationUrl, cookie);
    consentPage.searchParams.set("redirect_uri", "https://attacker.example/callback");

    const response = await decide(consentPage, cookie, { allow: true, access: "full" });

    await expectInvalidInput(response, {
      query: "This request to connect an app has expired or is not valid. Start connecting it again from the app.",
    });
  });

  it("sends the user back to the app without a code when they refuse", async () => {
    const { cookie } = await signUp();
    const { authorizationUrl } = await startConnecting();
    const consentPage = await consentPageFor(authorizationUrl, cookie);

    const response = await decide(consentPage, cookie, { allow: false });

    const callback = new URL(((await response.json()) as { redirectTo: string }).redirectTo);
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.has("code")).toBe(false);
  });
});

const database = createDatabase(inject("databaseUrl"));

afterAll(() => database.$client.end());

function leaveWorkspace(userId: string, workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    await sql`delete from members where user_id = ${userId} and workspace_id = ${workspaceId}`;
  });
}

function forgetConnections(userId: string, workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    await sql`delete from connected_apps where user_id = ${userId} and workspace_id = ${workspaceId}`;
  });
}

function listToolsWith(accessToken: string) {
  return call("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
}

describe("refreshing a token", () => {
  it("keeps it bound to the same user and workspace", async () => {
    const { cookie, session } = await signUp();
    const { provider } = await connect(cookie);
    const tokens = (await provider.tokens())!;
    const information = (await provider.clientInformation())!;

    const response = await call("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token!,
        client_id: information.client_id,
        resource: `${origin}/mcp`,
      }),
    });

    expect(response.status).toBe(200);
    const refreshed = (await response.json()) as { access_token: string };
    expect(claimsOf(refreshed.access_token)).toMatchObject({ sub: session.user.id, workspace_id: session.workspaceId });
    expect((await listToolsWith(refreshed.access_token)).status).toBe(200);
  });
});

describe("a token whose user left the workspace", () => {
  it("is refused with the challenge that sends the client to sign in again", async () => {
    const { cookie, session } = await signUp();
    const { provider } = await connect(cookie);
    const accessToken = (await provider.tokens())!.access_token;
    await leaveWorkspace(session.user.id, session.workspaceId);

    const response = await listToolsWith(accessToken);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
  });
});

describe("list_clients", () => {
  it("returns the workspace's clients as the REST API gives them, with a short text", async () => {
    const { cookie } = await signUp();
    await post("/v1/clients", acme, cookie);
    await post("/v1/clients", { ...acme, name: "Globex" }, cookie);
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_clients", arguments: {} });

    const rest = await (await api.request("/v1/clients", { headers: { cookie } })).json();
    expect(result.structuredContent).toEqual(rest);
    expect(result.content).toEqual([{ type: "text", text: "The workspace has 2 clients: Acme, Globex." }]);
  });

  it("never returns the clients of another workspace", async () => {
    const other = await signUp();
    await post("/v1/clients", { ...acme, name: "Other Workspace Client" }, other.cookie);
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const result = await client.callTool({ name: "list_clients", arguments: {} });

    expect(result.structuredContent).toMatchObject({ clients: [] });
    expect(result.content).toEqual([{ type: "text", text: "The workspace has no clients yet." }]);
  });
});

describe("access levels", () => {
  it("asks the user to choose an access level before allowing an app", async () => {
    const { cookie } = await signUp();
    const { authorizationUrl } = await startConnecting();
    const consentPage = await consentPageFor(authorizationUrl, cookie);

    const response = await decide(consentPage, cookie, { allow: true });

    await expectInvalidInput(response, { access: "Choose full access or read only." });
  });

  it("lets an app with read only access use the reading tools", async () => {
    const { cookie } = await signUp();
    await post("/v1/clients", acme, cookie);
    const { client } = await connect(cookie, "read_only");

    const result = await client.callTool({ name: "list_clients", arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: "The workspace has 1 client: Acme." }]);
  });
});

function readOnlyRefusal(tool: string) {
  return `${tool} is refused: this app has read only access to the workspace, so it can only use the reading tools. To let it make changes, revoke it in the settings and connect it again with full access.`;
}

async function toolClientOn(server: McpServer) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

function withWriteTool(server: McpServer) {
  let calls = 0;
  server.registerTool(
    "log_something",
    { inputSchema: z.object({}), outputSchema: z.object({ logged: z.boolean() }), annotations: { readOnlyHint: false } },
    async () => {
      calls += 1;
      return { content: [{ type: "text", text: "Logged." }], structuredContent: { logged: true } };
    },
  );
  server.registerTool("change_something", { inputSchema: z.object({ hours: z.number().positive() }) }, async () => {
    calls += 1;
    return { content: [{ type: "text", text: "Changed." }] };
  });
  return { calls: () => calls };
}

describe("a tool that changes something", () => {
  it("is refused to an app with read only access, also when it is added later, and does nothing", async () => {
    const server = accessBoundServer("read_only");
    const tool = withWriteTool(server);
    const client = await toolClientOn(server);

    const logged = await client.callTool({ name: "log_something", arguments: {} });
    const changed = await client.callTool({ name: "change_something", arguments: { hours: "not a number" } });

    expect(logged).toEqual({ isError: true, content: [{ type: "text", text: readOnlyRefusal("log_something") }] });
    expect(changed).toEqual({ isError: true, content: [{ type: "text", text: readOnlyRefusal("change_something") }] });
    expect(tool.calls()).toBe(0);
  });

  it("works for an app with full access", async () => {
    const server = accessBoundServer("full");
    const tool = withWriteTool(server);
    const client = await toolClientOn(server);

    const result = await client.callTool({ name: "log_something", arguments: {} });

    expect(result.structuredContent).toEqual({ logged: true });
    expect(tool.calls()).toBe(1);
  });
});

interface ConnectedAppView {
  id: string;
  name: string;
  workspaceName: string | null;
  access: Access;
  connectedAt: string;
  lastUsedAt: string | null;
}

async function connectedApps(cookie: string) {
  const response = await call("/v1/connected-apps", { headers: { cookie } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { apps: ConnectedAppView[] }).apps;
}

async function reconnect(provider: ReturnType<typeof memoryProvider>, cookie: string, access: Access) {
  const transport = transportFor(provider);
  await expect(new Client({ name: "test-agent", version: "1.0.0" }).connect(transport)).rejects.toThrow(UnauthorizedError);
  const consentPage = await consentPageFor(provider.authorizationUrl!, cookie);
  await transport.finishAuth((await allow(consentPage, cookie, access)).searchParams);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(transportFor(provider));
  return client;
}

function revoke(id: string, cookie: string) {
  return call(`/v1/connected-apps/${id}`, { method: "DELETE", headers: { cookie } });
}

describe("connected apps", () => {
  it("lists each app the user connected to the workspace, with its access level and last use", async () => {
    const { cookie } = await signUp();
    const settings = { companyName: "Studio Huygens", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
    expect((await send("PUT", "/v1/workspace/settings", settings, cookie)).status).toBe(200);
    const before = Date.now();
    const full = await connect(cookie, "full");
    await connect(cookie, "read_only");

    await full.client.callTool({ name: "list_clients", arguments: {} });

    const [first, second] = await connectedApps(cookie);
    expect(first).toMatchObject({ name: "Test Agent", workspaceName: "Studio Huygens", access: "full" });
    expect(second).toMatchObject({ name: "Test Agent", workspaceName: "Studio Huygens", access: "read_only" });
    expect(Date.parse(first!.lastUsedAt!)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(first!.connectedAt)).toBeGreaterThanOrEqual(before - 1000);
  });

  it("shows when an app was last used, and that a newly connected app was not used yet", async () => {
    const { cookie } = await signUp();
    const { authorizationUrl, transport } = await startConnecting();
    const callback = await allow(await consentPageFor(authorizationUrl, cookie), cookie, "read_only");
    await transport.finishAuth(callback.searchParams);

    const [app] = await connectedApps(cookie);

    expect(app).toMatchObject({ access: "read_only", lastUsedAt: null });
  });

  it("does not show the apps of another workspace", async () => {
    const other = await signUp();
    await connect(other.cookie);
    const { cookie } = await signUp();

    expect(await connectedApps(cookie)).toEqual([]);
  });
});

describe("revoking an app", () => {
  it("refuses its next call at once, with the challenge that sends the client to sign in again", async () => {
    const { cookie } = await signUp();
    const { provider } = await connect(cookie);
    const accessToken = (await provider.tokens())!.access_token;
    expect((await listToolsWith(accessToken)).status).toBe(200);
    const [app] = await connectedApps(cookie);

    expect((await revoke(app!.id, cookie)).status).toBe(204);

    const response = await listToolsWith(accessToken);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect(await connectedApps(cookie)).toEqual([]);
  });

  it("ends its refresh token too", async () => {
    const { cookie } = await signUp();
    const { provider } = await connect(cookie);
    const tokens = (await provider.tokens())!;
    const information = (await provider.clientInformation())!;
    const [app] = await connectedApps(cookie);
    await revoke(app!.id, cookie);

    const response = await call("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token!,
        client_id: information.client_id,
        resource: `${origin}/mcp`,
      }),
    });

    expect(response.status).toBe(400);
  });

  it("asks the user again when the app connects anew, and keeps the new access level", async () => {
    const { cookie } = await signUp();
    const { provider } = await connect(cookie, "full");
    const [app] = await connectedApps(cookie);
    await revoke(app!.id, cookie);

    const client = await reconnect(provider, cookie, "read_only");

    expect((await client.callTool({ name: "list_clients", arguments: {} })).isError).toBeFalsy();
    expect(await connectedApps(cookie)).toMatchObject([{ access: "read_only" }]);
  });

  it("cannot reach an app of another workspace", async () => {
    const other = await signUp();
    await connect(other.cookie);
    const [app] = await connectedApps(other.cookie);
    const { cookie } = await signUp();

    const response = await revoke(app!.id, cookie);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "This app is not connected to the workspace." });
    expect(await connectedApps(other.cookie)).toHaveLength(1);
  });

  it("does not let a token from before the revoke work again once the app is connected anew", async () => {
    const { cookie } = await signUp();
    const { provider } = await connect(cookie, "full");
    const oldAccessToken = (await provider.tokens())!.access_token;
    const [app] = await connectedApps(cookie);
    await revoke(app!.id, cookie);
    await new Promise((resolve) => setTimeout(resolve, 1100));

    await reconnect(provider, cookie, "read_only");

    expect((await listToolsWith(oldAccessToken)).status).toBe(401);
  });

  it("asks the user again when an app's token has no connection behind it", async () => {
    const { cookie, session } = await signUp();
    const { provider } = await connect(cookie);
    await forgetConnections(session.user.id, session.workspaceId);

    expect((await listToolsWith((await provider.tokens())!.access_token)).status).toBe(401);

    await reconnect(provider, cookie, "full");
    expect(await connectedApps(cookie)).toMatchObject([{ access: "full" }]);
  });

  it("answers an unknown app as not found", async () => {
    const { cookie } = await signUp();

    expect((await revoke("not-an-id", cookie)).status).toBe(404);
  });
});
