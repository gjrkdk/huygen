import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { expect } from "vitest";
import { api } from "./api";

export const origin = "http://localhost:3000";

export function call(path: string, init?: RequestInit, on: Served = api) {
  return on.fetch(new Request(`${origin}${path}`, init));
}

type Served = Pick<typeof api, "fetch">;

function fetchInProcess(on: Served) {
  return async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    request.signal.throwIfAborted();
    const response = await on.fetch(request);
    request.signal.throwIfAborted();
    return response;
  };
}

const redirectUrl = "http://127.0.0.1:33418/callback";

export function memoryProvider(): OAuthClientProvider & { authorizationUrl?: URL } {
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

export function transportFor(provider: OAuthClientProvider, on: Served = api) {
  return new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: provider, fetch: fetchInProcess(on) });
}

export async function startConnecting(on: Served = api) {
  const provider = memoryProvider();
  const transport = transportFor(provider, on);
  await expect(new Client({ name: "test-agent", version: "1.0.0" }).connect(transport)).rejects.toThrow(UnauthorizedError);
  return { provider, transport, authorizationUrl: provider.authorizationUrl! };
}

export async function consentPageFor(authorizationUrl: URL, cookie: string, on: Served = api) {
  const response = await on.fetch(new Request(authorizationUrl, { headers: { cookie }, redirect: "manual" }));
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location")!, origin);
  expect(location.pathname).toBe("/oauth/consent");
  return location;
}

export type Access = "full" | "read_only";

export function decide(consentPage: URL, cookie: string, decision: { allow: false } | { allow: true; access?: Access }, on: Served = api) {
  return call(
    "/v1/oauth/consent",
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ query: consentPage.search.slice(1), ...decision }),
    },
    on,
  );
}

export async function allow(consentPage: URL, cookie: string, access: Access = "full", on: Served = api) {
  const response = await decide(consentPage, cookie, { allow: true, access }, on);
  expect(response.status).toBe(200);
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  return new URL(redirectTo);
}

export type McpClient = Client;

export function textOf(result: { content?: unknown }) {
  return (result.content as { text: string }[])[0]!.text;
}

export async function connect(cookie: string, access: Access = "full", on: Served = api) {
  const { provider, transport, authorizationUrl } = await startConnecting(on);
  const callback = await allow(await consentPageFor(authorizationUrl, cookie, on), cookie, access, on);
  await transport.finishAuth(callback.searchParams);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(transportFor(provider, on));
  return { client, provider };
}
