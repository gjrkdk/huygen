import { chromium } from "/home/factory/work/huygen/8/apps/web/node_modules/@playwright/test/index.mjs";
import { randomUUID } from "node:crypto";
const base = "http://localhost:3001";
const out = "/tmp/claude-1001/s/975013607083/scratchpad/ev5";
const results = {};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, recordVideo: { dir: `${out}/video`, size: { width: 1100, height: 900 } } });
const page = await ctx.newPage(); page.setDefaultTimeout(90000);
const shot = (n) => page.screenshot({ path: `${out}/shots/${n}.png`, fullPage: true });
const log = (...a) => console.log(...a);

await page.goto(base + "/sign-up");
await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
await page.getByLabel("Password").fill("correct horse battery");
await page.getByRole("button", { name: "Sign up" }).click();
await page.waitForURL(/\/$/, { timeout: 120000, waitUntil: "commit" });

async function addClient(name) {
  await page.goto(base + "/clients");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await page.getByRole("listitem").filter({ hasText: name }).waitFor();
}
async function addProject(client, name, rate) {
  await page.goto(base + "/projects");
  await page.getByLabel("Client").selectOption({ label: client });
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Hourly rate (EUR)").fill(rate);
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("listitem").filter({ hasText: name }).first().waitFor();
}
async function addEntry(project, date, dur, note) {
  await page.goto(base + "/time");
  const f = page.getByRole("form", { name: "Add a time entry" });
  await f.getByLabel("Project").selectOption({ label: project });
  await f.getByLabel("Date").fill(date);
  await f.getByLabel("Duration").fill(dur);
  await f.getByLabel("Note").fill(note);
  await f.getByRole("button", { name: "Add entry" }).click();
  await page.getByText(note).first().waitFor();
}
await addClient("Acme"); await addClient("Beta");
await addProject("Acme", "Website", "100");
await addProject("Acme", "Support", "50");
await addProject("Beta", "Other", "80");
await addEntry("Website · Acme", "2026-11-01", "1:20", "Before-change work");
await addEntry("Support · Acme", "2026-11-10", "0:07", "Small fix");
await addEntry("Website · Acme", "2026-10-31", "2:00", "Outside period (before)");
await addEntry("Website · Acme", "2026-12-01", "2:00", "Outside period (after)");
await addEntry("Other · Beta", "2026-11-05", "3:00", "Other client");
await page.goto(base + "/projects");
const rf = page.getByLabel("New hourly rate for Website (EUR)");
await rf.fill("95.50");
await rf.locator("xpath=ancestor::form").getByRole("button", { name: "Change rate" }).click();
await page.waitForTimeout(800);
await addEntry("Website · Acme", "2026-11-30", "0:45", "After-change work (last day)");
await page.goto(base + "/time"); await shot("00-setup-time-page");

// AC7: no time
await page.goto(base + "/invoices");
const form = page.getByRole("form", { name: "Create a draft invoice" });
await form.getByLabel("Client").selectOption({ label: "Beta" });
await form.getByLabel("From").fill("2026-11-06"); await form.getByLabel("To").fill("2026-11-30");
await form.getByRole("button", { name: /Create/ }).click();
await page.waitForTimeout(1200); await shot("07-no-uninvoiced-time");
log("NOMSG:", await page.getByRole("alert").allTextContents());
log("URL after empty:", page.url());
log("LIST after empty:", await page.locator("main").innerText());

// AC1-5,8: create
await page.goto(base + "/invoices");
const f2 = page.getByRole("form", { name: "Create a draft invoice" });
await f2.getByLabel("Client").selectOption({ label: "Acme" });
await f2.getByLabel("From").fill("2026-11-01"); await f2.getByLabel("To").fill("2026-11-30");
await shot("01-form-filled");
await f2.getByRole("button", { name: /Create/ }).click();
await page.waitForURL(/\/invoices\/[0-9a-f-]+$/, { timeout: 120000, waitUntil: "commit" }); await page.getByText("No invoice number yet").waitFor({ timeout: 120000 });
await page.waitForTimeout(500); await shot("02-draft-page");
log("DRAFT:\n" + await page.locator("main").innerText());
const draftUrl = page.url();

// list
await page.goto(base + "/invoices"); await shot("12-invoice-list");
log("LIST:\n" + await page.locator("main").innerText());

// AC6 UI
await page.goto(base + "/time"); await shot("06-time-page-locked");
log("TIME:\n" + await page.locator("main").innerText());
const locked = page.getByRole("listitem").filter({ hasText: "Before-change work" });
log("locked edit buttons:", await locked.getByRole("button").count());
const free = page.getByRole("listitem").filter({ hasText: "Outside period (before)" });
log("free edit buttons:", await free.getByRole("button").allTextContents());

// API refusals through the browser session
const entries = await page.evaluate(async () => (await (await fetch("/v1/time-entries")).json()));
const arr = entries.days.flatMap((d) => d.entries);
const target = arr.find((e) => e.note === "Before-change work");
log("entry keys:", Object.keys(target));
const put = await page.evaluate(async (id) => { const r = await fetch(`/v1/time-entries/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2026-11-01", duration: "0:10", note: "x" }) }); return [r.status, await r.text()]; }, target.id);
log("PUT:", put);
const del = await page.evaluate(async (id) => { const r = await fetch(`/v1/time-entries/${id}`, { method: "DELETE" }); return [r.status, await r.text()]; }, target.id);
log("DELETE:", del);
const freeEntry = arr.find((e) => e.note === "Other client");
const delFree = await page.evaluate(async (id) => { const r = await fetch(`/v1/time-entries/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2026-11-05", duration: "3:00", note: "Other client" }) }); return r.status; }, freeEntry.id);
log("PUT on non-invoiced entry:", delFree);
// second draft same period -> nothing left
const again = await page.evaluate(async () => { const cs = await (await fetch("/v1/clients")).json(); const list = Array.isArray(cs) ? cs : Object.values(cs).find(Array.isArray); const a = list.find((c) => c.name === "Acme"); const r = await fetch("/v1/invoices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: a.id, from: "2026-11-01", to: "2026-11-30" }) }); return [r.status, await r.text()]; });
log("SECOND DRAFT:", again);
const inv = await page.evaluate(async () => (await (await fetch("/v1/invoices")).text()));
log("INVOICES API:", inv);
// delete attempt via UI-shaped page for entry on locked state done; open final draft page again
await page.goto(draftUrl); await shot("13-draft-final");
await ctx.close(); await browser.close();
