import { createRequire } from "node:module";
const require = createRequire("/home/factory/work/huygen/94/apps/web/package.json");
const { chromium } = require("@playwright/test");
const out = "/home/factory/tmp/claude-1001/s/975670285520/scratchpad/ev";
const base = "http://localhost:3197";
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base, viewport: { width: 1100, height: 900 }, recordVideo: { dir: `${out}/video`, size: { width: 1100, height: 900 } } });
const page = await context.newPage();
const shot = (n) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true });
const email = `verifier-${Date.now()}@example.com`;
await page.goto("/sign-up");
await page.getByLabel("Email address").fill(email);
await page.getByLabel("Password").fill("correct horse battery");
await page.getByRole("button", { name: "Sign up" }).click();
await page.waitForURL("**/time");
await page.getByRole("link", { name: "Clients" }).click();
for (const [l, v] of [["Name","Acme"],["Street","Keizersgracht 1"],["Postal code","1015 CJ"],["City","Amsterdam"],["Country (ISO code)","NL"]]) await page.getByLabel(l).fill(v);
await page.getByRole("button", { name: "Add client" }).click();
await page.getByRole("listitem").filter({ hasText: "Acme" }).waitFor();
await page.getByRole("link", { name: "Projects" }).click();
await page.getByLabel("Client").selectOption({ label: "Acme" });
await page.getByLabel("Name", { exact: true }).fill("Website");
await page.getByLabel("Hourly rate (EUR)").fill("95.50");
await page.getByRole("button", { name: "Add project" }).click();
await page.getByRole("listitem").filter({ hasText: "Website" }).waitFor();

async function addEntry(date, note) {
  await page.goto("/time");
  const f = page.getByRole("form", { name: "Add a time entry" });
  await f.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await f.getByLabel("Date").fill(date);
  await f.getByLabel("Duration").fill("1:30");
  await f.getByLabel("Note").fill(note);
  await f.getByRole("button", { name: "Add entry" }).click();
  await page.getByRole("listitem").filter({ hasText: note }).waitFor();
}
async function editAcme(fn) {
  await page.goto("/clients");
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme").first().click();
  await fn(acme);
  const saved = page.waitForResponse((r) => r.request().method() === "PUT" && r.ok());
  await acme.getByRole("button", { name: "Save client" }).click();
  await saved;
}
async function draft() {
  await page.goto("/invoices");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.getByRole("heading", { name: "Draft invoice for Acme" }).waitFor();
  return page.url();
}
const results = {};
await addEntry("2026-11-03", "Kick-off");
await editAcme((a) => a.getByLabel("Tax treatment").selectOption("reverse_charge"));
const url1 = await draft();
const id1 = url1.match(/[0-9a-f-]{36}/)[0]; console.log(url1);

// C2 warning before trying
const warn = page.getByText("which by law carries the client's VAT number, and the client has none");
await warn.waitFor();
const disabled = await page.getByRole("button", { name: "Finalise", exact: true }).isDisabled();
const hasLink = await page.getByRole("link", { name: "the client" }).getAttribute("href");
results.c2 = { warn: true, disabled, hasLink };
await shot("02-draft-warning");

// C1 API refusal
const r = await page.request.post(`/v1/invoices/${id1}/finalise?today=2026-12-11`, { data: {} });
const body = await r.text();
results.c1 = { status: r.status(), body };
await page.setContent(`<body style="font:16px monospace;padding:24px"><h2>POST /v1/invoices/${id1}/finalise</h2><p>HTTP ${r.status()}</p><pre style="white-space:pre-wrap">${body.replace(/</g,"&lt;")}</pre></body>`);
await shot("01-api-refusal");
await page.goto(url1);
await page.getByRole("heading", { name: "Draft invoice for Acme" }).waitFor();
const stillDraft = await page.getByRole("heading", { name: "Draft invoice for Acme" }).isVisible();
results.c1.stillDraft = stillDraft;

// follow link
await page.getByRole("link", { name: "the client" }).click();
await page.waitForURL("**/clients");
results.link = page.url();

// C3 add VAT number
await editAcme((a) => a.getByLabel("VAT number (optional)").fill("NL987654321B01"));
await page.goto(url1);
await page.getByRole("heading", { name: "Draft invoice for Acme" }).waitFor();
results.c3warnGone = (await page.getByText("which by law carries the client's VAT number").count()) === 0;
results.c3enabled = await page.getByRole("button", { name: "Finalise", exact: true }).isEnabled();
await shot("03-after-vat-number");
await page.getByRole("button", { name: "Finalise", exact: true }).click();
await page.getByRole("button", { name: "Yes, finalise" }).click();
const year = new Date().getFullYear();
await page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` }).waitFor();
results.c3finalised = true;
await shot("04-finalised");

// C4 other treatments, no VAT number
await editAcme(async (a) => { await a.getByLabel("VAT number (optional)").fill(""); await a.getByLabel("Tax treatment").selectOption("standard"); });
await addEntry("2026-11-05", "Standard work");
await draft();
results.c4standardWarn = await page.getByText("which by law carries").count();
await shot("05-standard-no-vat-draft");
await page.getByRole("button", { name: "Finalise", exact: true }).click();
await page.getByRole("button", { name: "Yes, finalise" }).click();
await page.getByRole("heading", { name: `Invoice ${year}-0002 for Acme` }).waitFor();
results.c4standard = true;
await shot("06-standard-finalised");
await editAcme((a) => a.getByLabel("Tax treatment").selectOption("outside_scope"));
await addEntry("2026-11-06", "Outside scope work");
await draft();
await page.getByRole("button", { name: "Finalise", exact: true }).click();
await page.getByRole("button", { name: "Yes, finalise" }).click();
await page.getByRole("heading", { name: `Invoice ${year}-0003 for Acme` }).waitFor();
results.c4outside = true;
await shot("07-outside-scope-finalised");
console.log(JSON.stringify(results, null, 1));
const video = page.video();
await context.close();
console.log(await video.path());
await browser.close();
