import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { expect, type Page } from "@playwright/test";

export const redirectUrl = "http://127.0.0.1:33419/callback";

export function memoryProvider(clientName = "Test Agent"): OAuthClientProvider & { authorizationUrl?: URL } {
  let information: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let verifier = "";
  let discovery: OAuthDiscoveryState | undefined;
  return {
    redirectUrl,
    clientMetadata: {
      client_name: clientName,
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

export async function openConsent(page: Page, baseURL: string | undefined, clientName?: string) {
  const mcpUrl = new URL("/mcp", baseURL);
  const provider = memoryProvider(clientName);
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
  await expect(new Client({ name: "test-agent", version: "1.0.0" }).connect(transport)).rejects.toThrow(UnauthorizedError);
  await page.route(`${redirectUrl}**`, (route) => route.fulfill({ body: "Connected" }));
  await page.goto(provider.authorizationUrl!.toString());
  return { mcpUrl, provider, transport };
}

export async function allowAndConnect(page: Page, { mcpUrl, provider, transport }: Awaited<ReturnType<typeof openConsent>>) {
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(`${redirectUrl}**`);
  await transport.finishAuth(new URL(page.url()).searchParams);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  return client;
}
