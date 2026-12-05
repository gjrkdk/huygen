import { chromium } from "/home/factory/work/huygen/8/apps/web/node_modules/@playwright/test/index.mjs";
import { randomUUID } from "node:crypto";

const base = "http://localhost:3001";
const out = "<output-dir>";
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1100, height: 900 },
  recordVideo: { dir: `${out}/video`, size: { width: 1100, height: 900 } },
});
const page = await ctx.newPage();
page.setDefaultTimeout(90000);
const shot = (n) => page.screenshot({ path: `${out}/shots/${n}.png`, fullPage: true });
const log = (...a) => console.log(...a);
const api = (method, path, body) =>
  page.evaluate(
    async ([method, path, body]) => {
      const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, text: await r.text() };
    },
    [method, path, body],
  );

async function signUp() {
  await page.goto(base + "/sign-up");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.waitForURL(/\/$/, { waitUntil: "commit" });
}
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

await signUp();
await addClient("Acme");
await addClient("Beta");
await addProject("Acme", "Website", "100");
await addProject("Acme", "Support", "50");
await addProject("Beta", "Other", "80");
await addEntry("Website · Acme", "2026-11-01", "1:20", "Before-change work");
await addEntry("Support · Acme", "2026-11-10", "0:07", "Small fix");
await addEntry("Website · Acme", "2026-10-31", "2:00", "Outside before");
await addEntry("Website · Acme", "2026-12-01", "2:00", "Outside after");
await addEntry("Other · Beta", "2026-11-05", "3:00", "Other client");
await page.goto(base + "/projects");
const rf = page.getByLabel("New hourly rate for Website (EUR)");
await rf.fill("95.50");
await rf.locator("xpath=ancestor::form").getByRole("button", { name: "Change rate" }).click();
await page.waitForTimeout(1000);
await addEntry("Website · Acme", "2026-11-30", "0:45", "After-change work");
await page.goto(base + "/time");
await shot("00-setup-time-page");

await page.goto(base + "/invoices");
let form = page.getByRole("form", { name: "Create a draft invoice" });
await form.getByLabel("Client").selectOption({ label: "Beta" });
await form.getByLabel("From").fill("2026-11-06");
await form.getByLabel("To").fill("2026-11-30");
await form.getByRole("button", { name: /Create/ }).click();
await page.waitForTimeout(1500);
await shot("07-no-uninvoiced-time");
log("AC7 alerts:", JSON.stringify(await page.getByRole("alert").allTextContents()), "url:", page.url());
log("AC7 invoices api:", (await api("GET", "/v1/invoices")).text);

await page.goto(base + "/invoices");
form = page.getByRole("form", { name: "Create a draft invoice" });
await form.getByLabel("Client").selectOption({ label: "Acme" });
await form.getByLabel("From").fill("2026-11-01");
await form.getByLabel("To").fill("2026-11-30");
await shot("01-form-filled");
await form.getByRole("button", { name: /Create/ }).click();
await page.waitForURL(/\/invoices\/[0-9a-f-]+$/, { waitUntil: "commit" });
await page.getByText("No invoice number yet").waitFor();
await page.waitForTimeout(600);
await shot("02-draft-page");
log("DRAFT PAGE:\n" + (await page.locator("main").innerText()));
const draftUrl = page.url();
const draftId = draftUrl.split("/").pop();
const detail = await api("GET", `/v1/invoices/${draftId}`);
log("DRAFT API:", detail.status, detail.text);

await page.goto(base + "/invoices");
await shot("12-invoice-list");
log("LIST:\n" + (await page.locator("main").innerText()));

await page.goto(base + "/time");
await shot("06-time-page-locked");
log("TIME PAGE:\n" + (await page.locator("main").innerText()));
const locked = page.getByRole("listitem").filter({ hasText: "Before-change work" });
log("buttons on claimed entry:", await locked.getByRole("button").count());
const free = page.getByRole("listitem").filter({ hasText: "Outside before" });
log("buttons on free entry:", JSON.stringify(await free.getByRole("button").allTextContents()));

const list = JSON.parse((await api("GET", "/v1/time-entries")).text);
const entries = list.days.flatMap((d) => d.entries);
const byNote = (n) => entries.find((e) => e.note === n);
for (const n of ["Before-change work", "Small fix", "After-change work"]) {
  const e = byNote(n);
  const put = await api("PUT", `/v1/time-entries/${e.id}`, { date: e.date, duration: "0:10", note: "x" });
  const del = await api("DELETE", `/v1/time-entries/${e.id}`);
  log(`AC6 ${n}: PUT ${put.status} ${put.text} | DELETE ${del.status} ${del.text}`);
}
for (const n of ["Outside before", "Outside after", "Other client"]) {
  const e = byNote(n);
  const put = await api("PUT", `/v1/time-entries/${e.id}`, { date: e.date, duration: "1:00", note: n });
  log(`AC6 unclaimed ${n}: PUT ${put.status}`);
}

const clients = JSON.parse((await api("GET", "/v1/clients")).text);
const clientList = Array.isArray(clients) ? clients : Object.values(clients).find(Array.isArray);
const acme = clientList.find((c) => c.name === "Acme");
const again = await api("POST", "/v1/invoices", { clientId: acme.id, from: "2026-11-01", to: "2026-11-30" });
log("AC7 second draft same period:", again.status, again.text);
const bad = await api("POST", "/v1/invoices", { clientId: acme.id, from: "2026-11-30", to: "2026-11-01" });
log("reversed range:", bad.status, bad.text);

await page.goto(draftUrl);
await shot("13-draft-final");

const docs = await api("GET", "/openapi.json");
log("openapi at /openapi.json:", docs.status);
const apiDoc = await api("GET", "/v1/openapi.json");
log("openapi at /v1/openapi.json:", apiDoc.status, /\/v1\/invoices|\/invoices/.test(apiDoc.text), apiDoc.text.includes("/invoices/{id}"));

await page.context().clearCookies();
await signUp();
const foreign = await api("GET", `/v1/invoices/${draftId}`);
log("ISOLATION other workspace GET draft:", foreign.status, foreign.text);
const foreignList = await api("GET", "/v1/invoices");
log("ISOLATION other workspace list:", foreignList.status, foreignList.text);
const foreignPost = await api("POST", "/v1/invoices", { clientId: acme.id, from: "2026-11-01", to: "2026-11-30" });
log("ISOLATION other workspace POST with foreign client:", foreignPost.status, foreignPost.text);
await page.goto(base + `/invoices/${draftId}`);
await page.waitForTimeout(1200);
await shot("14-isolation-other-workspace");

await ctx.close();
await browser.close();
