import { chromium, expect as baseExpect } from "/home/factory/work/huygen/129/apps/web/node_modules/@playwright/test/index.mjs";
const expect = baseExpect.configure({ timeout: 30000 });
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = "http://localhost:3197";
const OUT = "/home/factory/tmp/claude-1001/s/550392370134/scratchpad/evidence";
const VIDEO_DIR = `${OUT}/video`;
const FRAMES = `${OUT}/frames`;
mkdirSync(VIDEO_DIR, { recursive: true });
mkdirSync(FRAMES, { recursive: true });
const password = "correct horse battery";
const results = [];
const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 900 } },
  baseURL: BASE,
});
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });

async function signUp(email) {
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time", { timeout: 30000 });
}

async function fillSettings({ company, street, postal, city, country, vat, taxName, iban, contact }) {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByLabel("Company name").fill(company);
  await page.getByLabel("Street").fill(street);
  await page.getByLabel("Postal code").fill(postal);
  await page.getByLabel("City").fill(city);
  await page.getByLabel("Country", { exact: false }).first().fill(country);
  await page.getByLabel("VAT number").fill(vat);
  await page.getByLabel("Tax name").fill(taxName);
  await page.getByLabel("IBAN").fill(iban);
  await page.getByLabel("Contact name for e-invoices").fill(contact.name);
  await page.getByLabel("Contact phone for e-invoices").fill(contact.phone);
  await page.getByLabel("Contact email for e-invoices").fill(contact.email);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
}

async function addClient(client) {
  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add client" }) });
  await form.getByLabel("Name").fill(client.name);
  await form.getByLabel("Street").fill(client.street);
  await form.getByLabel("Postal code").fill(client.postal);
  await form.getByLabel("City").fill(client.city);
  await form.getByLabel("Country (ISO code)").fill(client.country);
  await form.getByLabel("VAT number (optional)").fill(client.vat);
  await form.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: client.name })).toBeVisible();
}

async function addProject(client, name) {
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: client });
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Hourly rate (EUR)").fill("100");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
}

async function addTimeEntry(date, duration, note, project) {
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: project });
  await addForm.getByLabel("Date").fill(date);
  await addForm.getByLabel("Duration").fill(duration);
  await addForm.getByLabel("Note").fill(note);
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: note })).toBeVisible();
}

async function draftAndFinalise(client, number) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: client });
  await draftForm.getByLabel("From").fill("2026-11-01");
  await draftForm.getByLabel("To").fill("2026-11-30");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await page.waitForTimeout(1500);
  if (!(await page.getByRole("heading", { name: `Draft invoice for ${client}` }).isVisible())) {
    log(`DEBUG url=${page.url()} text=${(await page.locator("main").innerText()).slice(0, 800).replace(/\n/g, " | ")}`);
  }
  await expect(page.getByRole("heading", { name: `Draft invoice for ${client}` })).toBeVisible();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${number} for ${client}` })).toBeVisible();
}

async function creditCurrent(number, client) {
  await page.getByRole("button", { name: "Credit invoice" }).click();
  await page.getByRole("button", { name: "Yes, credit" }).click();
  await expect(page.getByRole("heading", { name: new RegExp(`Credit note 2026-\\d{4} for ${client}`) })).toBeVisible();
}

async function openInvoiceFromList(client, number) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(`${number} · ${client}`) }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${number} for ${client}` })).toBeVisible();
}

async function criterion(id, label, fn) {
  log(`START ${id}: ${label}`);
  try {
    const evidence = await fn();
    results.push({ id, label, result: "geslaagd", ...evidence });
    log(`PASS ${id}`);
  } catch (error) {
    await shot(`${id}-FAILED`).catch(() => {});
    results.push({ id, label, result: "mislukt", error: String(error.message ?? error).split("\n").slice(0, 12).join("\n") });
    log(`FAIL ${id}: ${error.message?.split("\n")[0]}`);
  }
}

const stamp = Date.now();
const beEmail = `verifier-be-${stamp}@example.com`;
const deEmail = `verifier-de-${stamp}@example.com`;

// Belgian workspace on Peppol: criteria 1 and 2.
await page.goto("/sign-up");
await signUp(beEmail);
await fillSettings({
  company: "Gent Studio BV", street: "Veldstraat 1", postal: "9000", city: "Gent", country: "BE",
  vat: "BE0123456749", taxName: "BTW", iban: "BE68539007547034",
  contact: { name: "Christiaan Huygens", phone: "+32 9 123 45 67", email: "billing@gentstudio.example" },
});
const peppol = page.getByRole("region", { name: "Peppol" });
await peppol.getByRole("button", { name: "Connect to Peppol" }).click();
await expect(peppol).toContainText("Pending.");
await page.reload();
await expect(peppol).toContainText("Verified. Your workspace can send invoices over Peppol.");
await addClient({ name: "Acme", street: "Meir 1", postal: "2000", city: "Antwerpen", country: "BE", vat: "BE0987654394" });
await addProject("Acme", "Website");
await addTimeEntry("2026-11-03", "2:00", "Kick-off", "Website · Acme");
await draftAndFinalise("Acme", "2026-0001");

await criterion("criterium-1", "Gekrediteerde factuur met verzendgeschiedenis", async () => {
  const sending = page.getByRole("region", { name: "Peppol sending" });
  await sending.getByRole("button", { name: "Send via Peppol" }).click();
  await expect(sending).toContainText("Sending since");
  // frames for the GIF: the sending status moves to delivered
  for (let i = 0; i < 6; i++) {
    await page.screenshot({ path: `${FRAMES}/send-${i}.png`, clip: { x: 0, y: 0, width: 1280, height: 900 } });
    await page.waitForTimeout(400);
    if (i === 2) await page.reload();
  }
  await page.reload();
  await expect(sending).toContainText("Delivered since");
  await creditCurrent("2026-0001", "Acme");
  await openInvoiceFromList("Acme", "2026-0001");
  const sendingAfter = page.getByRole("region", { name: "Peppol sending" });
  const message = "This invoice is credited, so it cannot be sent again over Peppol. Send its credit note instead.";
  await expect(sendingAfter).toContainText(message);
  await expect(sendingAfter).not.toContainText("is not sent over Peppol");
  await expect(sendingAfter).toContainText("Delivered since");
  await sendingAfter.scrollIntoViewIfNeeded();
  await shot("criterium-1-credited-with-history");
  return { screenshot: "criterium-1-credited-with-history.png", message };
});

await criterion("criterium-2", "Gekrediteerde factuur zonder verzendgeschiedenis houdt de huidige melding", async () => {
  await addTimeEntry("2026-11-05", "1:00", "Follow-up", "Website · Acme");
  await draftAndFinalise("Acme", "2026-0003");
  await creditCurrent("2026-0003", "Acme");
  await openInvoiceFromList("Acme", "2026-0003");
  const sending = page.getByRole("region", { name: "Peppol sending" });
  const message = "This invoice is credited, so it is not sent over Peppol. Send its credit note instead.";
  await expect(sending).toContainText("Not sent over Peppol.");
  await expect(sending).toContainText(message);
  await expect(sending).not.toContainText("cannot be sent again");
  await sending.scrollIntoViewIfNeeded();
  await shot("criterium-2-credited-without-history");
  return { screenshot: "criterium-2-credited-without-history.png", message };
});

// German workspace with XRechnung: criterion 3.
const deContext = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 900 } },
  baseURL: BASE,
});
const dePage = await deContext.newPage();
const deShot = (name) => dePage.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
await criterion("criterium-3", "XRechnung-factuur toont geen Peppol-ontvangerbericht en doet geen opzoeking", async () => {
  return await xrechnungCriterion(dePage, deShot, deEmail);
});

async function xrechnungCriterion(p, s, email) {
  // Use a dedicated page for the German workspace; helpers below act on `p`.
  await p.goto("/sign-up");
  await p.getByLabel("Email address").fill(email);
  await p.getByLabel("Password").fill(password);
  await p.getByRole("button", { name: "Sign up" }).click();
  await expect(p).toHaveURL("/time", { timeout: 30000 });
  await p.getByRole("link", { name: "Settings" }).click();
  await expect(p.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await p.getByLabel("Company name").fill("Berlin Studio GmbH");
  await p.getByLabel("Street").fill("Friedrichstrasse 1");
  await p.getByLabel("Postal code").fill("10117");
  await p.getByLabel("City").fill("Berlin");
  await p.getByLabel("Country", { exact: false }).first().fill("DE");
  await p.getByLabel("VAT number").fill("DE123456789");
  await p.getByLabel("Tax name").fill("USt");
  await p.getByLabel("IBAN").fill("DE89370400440532013000");
  await p.getByLabel("Contact name for e-invoices").fill("Max Mustermann");
  await p.getByLabel("Contact phone for e-invoices").fill("+49 30 123456");
  await p.getByLabel("Contact email for e-invoices").fill("billing@berlin-studio.example");
  await p.getByRole("button", { name: "Save", exact: true }).click();
  await expect(p.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await p.getByRole("link", { name: "Clients" }).click();
  const form = p.locator("form").filter({ has: p.getByRole("button", { name: "Add client" }) });
  await form.getByLabel("Name").fill("Muller GmbH");
  await form.getByLabel("Street").fill("Hauptstrasse 5");
  await form.getByLabel("Postal code").fill("80331");
  await form.getByLabel("City").fill("Munchen");
  await form.getByLabel("Country (ISO code)").fill("DE");
  await form.getByLabel("VAT number (optional)").fill("DE987654321");
  await form.getByRole("button", { name: "Add client" }).click();
  await expect(p.getByRole("listitem").filter({ hasText: "Muller GmbH" })).toBeVisible();

  await p.getByRole("link", { name: "Projects" }).click();
  await p.getByLabel("Client").selectOption({ label: "Muller GmbH" });
  await p.getByLabel("Name", { exact: true }).fill("Shop");
  await p.getByLabel("Hourly rate (EUR)").fill("100");
  await p.getByRole("button", { name: "Add project" }).click();
  await expect(p.getByRole("listitem").filter({ hasText: "Shop" })).toBeVisible();

  await p.getByRole("link", { name: "Time" }).click();
  const addForm = p.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Shop · Muller GmbH" });
  await addForm.getByLabel("Date").fill("2026-11-03");
  await addForm.getByLabel("Duration").fill("2:00");
  await addForm.getByLabel("Note").fill("Shop setup");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(p.getByRole("listitem").filter({ hasText: "Shop setup" })).toBeVisible();

  await p.getByRole("link", { name: "Invoices", exact: true }).click();
  const draftForm = p.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Muller GmbH" });
  await draftForm.getByLabel("From").fill("2026-11-01");
  await draftForm.getByLabel("To").fill("2026-11-30");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(p.getByRole("heading", { name: "Draft invoice for Muller GmbH" })).toBeVisible();
  await p.getByRole("button", { name: "Finalise", exact: true }).click();
  await p.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(p.getByRole("heading", { name: /Invoice 2026-0001 for Muller GmbH/ })).toBeVisible();

  await expect(p.getByRole("link", { name: "Download XRechnung" })).toBeVisible();
  await expect(p.getByLabel("Peppol", { exact: true })).toHaveCount(0);
  await expect(p.getByText(/Client is not on Peppol|Client can receive on Peppol|Fill in the client's Peppol identifier/)).toHaveCount(0);
  const sending = p.getByRole("region", { name: "Peppol sending" });
  await expect(sending).toContainText("An XRechnung is not sent over Peppol. Download it and e-mail it to the client.");
  await sending.scrollIntoViewIfNeeded();
  await s("criterium-3-xrechnung-invoice");
  const invoiceId = p.url().split("/invoices/")[1];
  const lookup = await p.request.get(`/v1/invoices/${invoiceId}/peppol-recipient`);
  log(`CONTROL peppol-recipient status=${lookup.status()}`);
  return { screenshot: "criterium-3-xrechnung-invoice.png", note: "geen Peppol-kennisgeving; XRechnung-melding in het verzendpaneel", peppolRecipientEndpointStatus: lookup.status() };
}

log("DONE");
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
await context.close();
await deContext.close();
await browser.close();
console.log(JSON.stringify(results, null, 2));
