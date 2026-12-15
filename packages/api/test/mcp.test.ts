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

function decide(consentPage: URL, cookie: string, allow: boolean) {
  return call("/v1/oauth/consent", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ query: consentPage.search.slice(1), allow }),
  });
}

async function allow(consentPage: URL, cookie: string) {
  const response = await decide(consentPage, cookie, true);
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return new URL(redirectTo);
}

async function connect(cookie: string) {
  const { provider, transport, authorizationUrl } = await startConnecting();
  const callback = await allow(await consentPageFor(authorizationUrl, cookie), cookie);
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

    const response = await decide(consentPage, cookie, true);

    await expectInvalidInput(response, {
      query: "This request to connect an app has expired or is not valid. Start connecting it again from the app.",
    });
  });

  it("sends the user back to the app without a code when they refuse", async () => {
    const { cookie } = await signUp();
    const { authorizationUrl } = await startConnecting();
    const consentPage = await consentPageFor(authorizationUrl, cookie);

    const response = await decide(consentPage, cookie, false);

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
