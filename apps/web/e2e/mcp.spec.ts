import { randomUUID } from "node:crypto";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { expect, test } from "@playwright/test";
import { password } from "./steps";

const redirectUrl = "http://127.0.0.1:33419/callback";

function memoryProvider(): OAuthClientProvider & { authorizationUrl?: URL } {
  let information: StoredOAuthClientInformation | undefined;
  let tokens: StoredOAuthTokens | undefined;
  let verifier = "";
  let discovery: OAuthDiscoveryState | undefined;
  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Test Agent",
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

test("a user connects an MCP client with the URL alone and it lists the workspace's clients", async ({ page, baseURL }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
  await page.goto("/clients");
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");

  const mcpUrl = new URL("/mcp", baseURL);
  const provider = memoryProvider();
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
  await expect(new Client({ name: "test-agent", version: "1.0.0" }).connect(transport)).rejects.toThrow(UnauthorizedError);

  await page.route(`${redirectUrl}**`, (route) => route.fulfill({ body: "Connected" }));
  await page.goto(provider.authorizationUrl!.toString());
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Connect Test Agent to Huygen" })).toBeVisible();
  await expect(page.getByText("Test Agent asks for access to your workspace.")).toBeVisible();
  await expect(page.getByText("Huygen sends you back to 127.0.0.1:33419.")).toBeVisible();
  await page.getByRole("button", { name: "Allow full access" }).click();
  await page.waitForURL(`${redirectUrl}**`);

  await transport.finishAuth(new URL(page.url()).searchParams);
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  const result = await client.callTool({ name: "list_clients", arguments: {} });

  expect(result.content).toEqual([{ type: "text", text: "The workspace has 1 client: Acme." }]);
  await client.close();
});
