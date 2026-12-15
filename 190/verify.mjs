import { createRequire } from "node:module";
const W = "/home/worker/work/huygen/190/apps/web/";
const require = createRequire(W + "package.json");
const { chromium, expect } = require("@playwright/test");
const { Client, StreamableHTTPClientTransport, UnauthorizedError } = await import(W + "node_modules/@modelcontextprotocol/client/dist/index.mjs").catch(() => import(require.resolve("@modelcontextprotocol/client")));
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const OUT = "/home/worker/tmp/claude-1001/s/689580835611/scratchpad/ev/";
const BASE = "http://localhost:3407";
const results = [];
const note = (k, v) => { results.push(`${k}: ${v}`); console.log(k, v); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1100, height: 900 }, recordVideo: { dir: OUT + "video", size: { width: 1100, height: 900 } } });
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
const shot = (n) => page.screenshot({ path: OUT + n + ".png", fullPage: true });
const pw = "correct horse battery";

async function signUp() {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(pw);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
  await page.getByRole("link", { name: "Clients" }).click();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Studio B.V.");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  return email;
}
async function fetchHarvest() {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Import from Harvest" }).click();
  await page.getByLabel("Personal access token").fill("e2e-harvest-token");
  await page.getByLabel("Account id").fill("1000");
  await page.getByRole("button", { name: "Fetch from Harvest" }).click();
  await expect(page.getByRole("heading", { name: "Import from Harvest" })).toBeVisible();
}
const api = async (m, p, data) => { const r = await page.request.fetch(BASE + p, { method: m, data, headers: { origin: BASE } }); let b; try { b = await r.json(); } catch { b = await r.text(); } return { s: r.status(), b }; };

// ---- Workspace A: criteria 1,2,3,4(confirm),6
await signUp();
await fetchHarvest();
await shot("c4-a-preview-suggestion");
const numbering = page.getByRole("group", { name: "Invoice numbering" });
note("c4 preview text", await numbering.innerText());
note("c4 prefix", JSON.stringify(await numbering.getByLabel("Prefix").inputValue()));
note("c4 next", await numbering.getByLabel("Next number").inputValue());
await page.getByRole("button", { name: "Import into Huygen" }).click();
await expect(page.getByRole("status")).toHaveText(/Imported/);
await shot("c1-imported");
await page.getByRole("link", { name: "See your time" }).click();
await page.waitForTimeout(500);
const locked = page.getByRole("listitem").filter({ hasText: "App screens" });
await expect(locked).toContainText("Invoiced in Harvest #1001");
note("c2 locked text", (await locked.innerText()).replace(/\n/g, " | "));
note("c3 locked edit/delete buttons", `${await locked.getByRole("button", { name: "Edit" }).count()}/${await locked.getByRole("button", { name: "Delete" }).count()}`);
const free = page.getByRole("listitem").filter({ hasText: "Homepage design" });
note("c3 free edit/delete buttons", `${await free.getByRole("button", { name: "Edit" }).count()}/${await free.getByRole("button", { name: "Delete" }).count()}`);
await shot("c2-time-list");

const list = await api("GET", "/v1/time-entries");
const entries = (list.b.days ?? []).flatMap((d) => d.entries);
const lockedEntry = entries.find((e) => e.note === "App screens");
note("c1 api entry", JSON.stringify({ note: lockedEntry?.note, tool: 0, invoicedElsewhere: lockedEntry?.invoicedElsewhere, onInvoice: lockedEntry?.onInvoice, status: list.s }));
note("c1 other entries invoicedElsewhere", JSON.stringify(entries.filter((e) => e.note !== "App screens").map((e) => [e.note, e.invoicedElsewhere])));
const put = await api("PUT", `/v1/time-entries/${lockedEntry.id}`, { projectId: lockedEntry.project.id, date: "2026-11-03", duration: "1:00", note: "changed" });
note("c3 PUT", `${put.s} ${JSON.stringify(put.b)}`);
const del = await api("DELETE", `/v1/time-entries/${lockedEntry.id}`);
note("c3 DELETE", `${del.s} ${JSON.stringify(del.b)}`);
const wk = await api("GET", "/v1/time-entries/week?date=2026-11-03");
note("c3 week view row for locked", JSON.stringify(wk.b).slice(0,1500));

// draft for the locked day only
await page.goto("/invoices");
await page.getByLabel("Client").selectOption({ label: "Acme" });
await page.getByLabel("From").fill("2026-11-03");
await page.getByLabel("To").fill("2026-11-03");
await page.getByRole("button", { name: "Create draft" }).click();
await expect(page.getByRole("form", { name: "Create a draft invoice" }).getByRole("alert")).toBeVisible();
note("c3 draft one day (locked + 'A colleague' not mine)", await page.getByRole("form", { name: "Create a draft invoice" }).getByRole("alert").innerText());
await shot("c3-draft-refused");
// MCP
{
  const redirectUrl = "http://127.0.0.1:33419/callback";
  let info, tokens, verifier = "", disc, authUrl;
  const provider = { redirectUrl, clientMetadata: { client_name: "Verifier", redirect_uris: [redirectUrl], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
    clientInformation: () => info, saveClientInformation: (s) => { info = s; }, tokens: () => tokens, saveTokens: (s) => { tokens = s; },
    invalidateCredentials: () => { tokens = undefined; }, redirectToAuthorization(u) { authUrl = u; }, saveCodeVerifier: (s) => { verifier = s; }, codeVerifier: () => verifier,
    saveDiscoveryState: (s) => { disc = s; }, discoveryState: () => disc };
  const mcpUrl = new URL("/mcp", BASE);
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider });
  try { await new Client({ name: "v", version: "1" }).connect(transport); } catch (e) { if (!(e instanceof UnauthorizedError)) throw e; }
  await page.route(`${redirectUrl}**`, (r) => r.fulfill({ body: "Connected" }));
  await page.goto(authUrl.toString());
  await shot("c3-mcp-consent");
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(`${redirectUrl}**`);
  await transport.finishAuth(new URL(page.url()).searchParams);
  const client = new Client({ name: "v", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider }));
  const r = await client.callTool({ name: "list_unbilled_time", arguments: {} });
  const text = JSON.stringify(r.structuredContent ?? r.content);
  note("c3 MCP list_unbilled_time", JSON.stringify({ homepage: /Homepage design/.test(text), appScreens: /App screens/.test(text), isError: r.isError ?? false }));
  writeFileSync(OUT + "mcp-list-unbilled.json", JSON.stringify(r.structuredContent ?? r.content, null, 2));
  const logged = entries.find((e) => e.note === "App screens");
  const names = (await client.listTools()).tools.map((t) => t.name);
  note("mcp tools", names.join(","));
  await client.close();
}

await page.goto("/invoices");
await page.getByLabel("Client").selectOption({ label: "Acme" });
await page.getByLabel("From").fill("2026-11-01");
await page.getByLabel("To").fill("2026-11-30");
await page.getByRole("button", { name: "Create draft" }).click();
await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
await page.waitForTimeout(500);
const body = await page.locator("main").innerText();
note("c3 draft month contains", JSON.stringify({ homepage: /Homepage design/.test(body), planning: /Planning call/.test(body), appScreens: /App screens/.test(body) }));
await shot("c3-draft-month");

// settings numbering
await page.goto("/settings");
await expect(page.getByText(/The next finalised invoice gets number/)).toBeVisible();
note("c4 settings after confirm", await page.getByText(/The next finalised invoice gets number/).innerText());
await shot("c4-a-settings-confirmed");

// criterion 6: invoices list
const inv = await api("GET", "/v1/invoices");
note("c6 invoices API", JSON.stringify(inv.b).slice(0,600));
await page.goto("/invoices");
await shot("c6-invoices-list");

// ---- Workspace B: change numbering + skip on another
await page.context().clearCookies();
await signUp();
await fetchHarvest();
await numbering.getByLabel("Prefix").fill("HV-");
await numbering.getByLabel("Next number").fill("2000");
await shot("c4-b-preview-changed");
await page.getByRole("button", { name: "Import into Huygen" }).click();
await expect(page.getByRole("status")).toHaveText(/Imported/);
await page.goto("/settings");
note("c4 settings after change", await page.getByText(/The next finalised invoice gets number/).innerText());
await shot("c4-b-settings-changed");

await page.context().clearCookies();
const emailC = await signUp();
await fetchHarvest();
await page.getByLabel("Continue the invoice numbering after Harvest").uncheck();
await shot("c4-c-preview-skipped");
await page.goto("/settings");
const beforeSkip = await page.getByText(/The next finalised invoice gets number/).innerText();
await page.goBack().catch(() => {});
await fetchHarvest();
await page.getByLabel("Continue the invoice numbering after Harvest").uncheck();
await page.getByRole("button", { name: "Import into Huygen" }).click();
await expect(page.getByRole("status")).toHaveText(/Imported/);
await page.goto("/settings");
note("c4 settings before/after skip", `${beforeSkip} -> ${await page.getByText(/The next finalised invoice gets number/).innerText()}`);
await shot("c4-c-settings-skipped");

// ---- Workspace D: finalised invoice first -> no suggestion
await page.context().clearCookies();
await signUp();
await page.getByRole("link", { name: "Time" }).click();
const addForm = page.getByRole("form", { name: "Add a time entry" });
await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
await addForm.getByLabel("Date").fill("2026-11-03");
await addForm.getByLabel("Duration").fill("1:30");
await addForm.getByLabel("Note").fill("Kick-off");
await addForm.getByRole("button", { name: "Add entry" }).click();
await expect(page.getByRole("listitem").filter({ hasText: "Kick-off" })).toBeVisible();
await page.getByRole("link", { name: "Invoices" }).click();
await page.getByLabel("Client").selectOption({ label: "Acme" });
await page.getByLabel("From").fill("2026-11-01");
await page.getByLabel("To").fill("2026-11-30");
await page.getByRole("button", { name: "Create draft" }).click();
await page.getByRole("button", { name: "Finalise", exact: true }).click();
await page.getByRole("button", { name: "Yes, finalise" }).click();
await expect(page.getByRole("heading", { name: /^Invoice \d{4}-0001 for Acme/ })).toBeVisible();
await page.goto("/settings");
const beforeD = await page.getByText(/The next finalised invoice gets number/).innerText();
await fetchHarvest();
note("c5 numbering group count", String(await numbering.count()));
note("c5 preview mentions numbering", String(/invoice number/i.test(await page.locator("main").innerText())));
await shot("c5-preview-no-numbering");
await page.getByRole("button", { name: "Import into Huygen" }).click();
await expect(page.getByRole("status")).toHaveText(/Imported/);
await page.goto("/settings");
note("c5 settings before/after", `${beforeD} -> ${await page.getByText(/The next finalised invoice gets number/).innerText()}`);
await shot("c5-settings-unchanged");
await page.goto("/time");
await expect(page.getByRole("listitem").filter({ hasText: "App screens" })).toContainText("Invoiced in Harvest #1001");
await shot("c5-time-list");
// numbering refused on API in D
const imp = await api("POST", "/v1/imports/harvest", { token: "e2e-harvest-token", accountId: "1000" });
note("c5 api stage", `${imp.s}`);
if (imp.s < 300) {
  const conf = await api("POST", `/v1/imports/${imp.b.id}/confirm`, { invoiceNumbering: { prefix: "X-", nextNumber: 5 } });
  note("c5 api confirm with numbering after finalised", `${conf.s} ${JSON.stringify(conf.b).slice(0, 200)}`);
}

writeFileSync(OUT + "results.txt", results.join("\n") + "\n");
const v = page.video();
await ctx.close();
await browser.close();
console.log("video", await v.path());
