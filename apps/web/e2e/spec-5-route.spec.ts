import { randomUUID } from "node:crypto";
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import { expect, test } from "@playwright/test";
import { memoryProvider, redirectUrl } from "./mcp-client";
import { password, signUpWithProject } from "./steps";

interface Named {
  id: string;
  name: string;
}

test("a user connects Claude with full access, it logs time and drafts an invoice, the time list shows where the time came from, and after revoking it is refused", async ({ page, baseURL }) => {
  const email = `${randomUUID()}@example.com`;
  await signUpWithProject(page, email);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");

  const mcpUrl = new URL("/mcp", baseURL);
  const provider = memoryProvider("Claude");
  const firstTry = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
  await expect(new Client({ name: "claude", version: "1.0.0" }).connect(firstTry)).rejects.toThrow(UnauthorizedError);

  await page.route(`${redirectUrl}**`, (route) => route.fulfill({ body: "Connected" }));
  await page.goto(provider.authorizationUrl!.toString());
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Connect Claude to Huygen" })).toBeVisible();
  await page.getByRole("radio", { name: /Full access/ }).check();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(`${redirectUrl}**`);
  await firstTry.finishAuth(new URL(page.url()).searchParams);

  const claude = new Client({ name: "claude", version: "1.0.0" });
  await claude.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  const { projects } = (await claude.callTool({ name: "list_projects", arguments: {} })).structuredContent as { projects: Named[] };
  const website = projects.find(({ name }) => name === "Website")!;
  const { clients } = (await claude.callTool({ name: "list_clients", arguments: {} })).structuredContent as { clients: Named[] };
  const acme = clients.find(({ name }) => name === "Acme")!;

  const logged = await claude.callTool({
    name: "log_time",
    arguments: { projectId: website.id, date: "2026-12-03", duration: "2:00", note: "Design review with the agent" },
  });
  expect(logged.isError).toBeFalsy();
  expect(logged.content).toEqual([{ type: "text", text: "Logged 2:00 on Website (Acme) on 3 Dec 2026." }]);

  const drafted = await claude.callTool({
    name: "create_invoice_draft",
    arguments: { clientId: acme.id, from: "2026-12-01", to: "2026-12-31", today: "2026-12-15" },
  });
  expect(drafted.isError).toBeFalsy();
  expect(drafted.content).toEqual([expect.objectContaining({ text: expect.stringMatching(/^Draft invoice for Acme, /) })]);

  await page.goto("/time");
  const day = page.getByRole("region", { name: "Thursday 3 December 2026" });
  await expect(day.getByRole("listitem").filter({ hasText: "Design review with the agent" })).toContainText("via Claude (MCP)");

  await page.goto("/invoices");
  const invoices = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  await expect(invoices.filter({ hasText: "Acme" })).toContainText("Draft");

  await page.goto("/settings");
  const connected = page.getByRole("region", { name: "Connected apps" });
  const app = connected.getByRole("listitem", { name: "Claude" });
  await expect(app).toContainText("Full access");
  await app.getByRole("button", { name: "Revoke" }).click();
  await expect(connected.getByText("No apps are connected.")).toBeVisible();

  await expect(claude.callTool({ name: "list_clients", arguments: {} })).rejects.toThrow(UnauthorizedError);
  await claude.close();
});
