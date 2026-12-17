import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { addTimeEntry, password } from "./steps";

async function addClient(page: Page, client: { name: string; street: string; postalCode: string; city: string; vatNumber: string; buyerReference?: string }) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add client" }) });
  await form.getByLabel("Name").fill(client.name);
  await form.getByLabel("Street").fill(client.street);
  await form.getByLabel("Postal code").fill(client.postalCode);
  await form.getByLabel("City").fill(client.city);
  await form.getByLabel("Country (ISO code)").fill("BE");
  await form.getByLabel("VAT number (optional)").fill(client.vatNumber);
  await form.getByLabel("Buyer reference for e-invoices (optional)").fill(client.buyerReference ?? "");
  await form.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: client.name })).toBeVisible();
}

async function addProject(page: Page, client: string, name: string) {
  await page.getByLabel("Client").selectOption({ label: client });
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Hourly rate (EUR)").fill("100");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
}

async function finaliseInvoiceFor(page: Page, client: string, number: string) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: client });
  await draftForm.getByLabel("From").fill("2026-11-01");
  await draftForm.getByLabel("To").fill("2026-11-30");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: `Draft invoice for ${client}` })).toBeVisible();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${number} for ${client}` })).toBeVisible();
}

test("a Belgian user sends an invoice over Peppol and sees it delivered, and sees why nothing is sent to a client not on Peppol", async ({ page }) => {
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  const peppol = page.getByRole("region", { name: "Peppol" });
  await expect(peppol).toContainText("Not connected.");

  await page.getByLabel("Company name").fill("Gent Studio BV");
  await page.getByLabel("Street").fill("Veldstraat 1");
  await page.getByLabel("Postal code").fill("9000");
  await page.getByLabel("City").fill("Gent");
  await page.getByLabel("Country").fill("BE");
  await page.getByLabel("VAT number").fill("BE0123456749");
  await page.getByLabel("Tax name").fill("BTW");
  await page.getByLabel("IBAN").fill("BE68539007547034");
  await page.getByLabel("Contact name for e-invoices").fill("Christiaan Huygens");
  await page.getByLabel("Contact phone for e-invoices").fill("+32 9 123 45 67");
  await page.getByLabel("Contact email for e-invoices").fill("billing@gentstudio.example");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  await expect(page.getByText("Derived: 0208 0123456749.")).toBeVisible();

  await peppol.getByRole("button", { name: "Connect to Peppol" }).click();
  await expect(peppol).toContainText("Pending.");
  await expect(peppol.getByRole("link", { name: "Complete the identity check" })).toBeVisible();
  await page.reload();
  await expect(peppol).toContainText("Verified. Your workspace can send invoices over Peppol.");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await addClient(page, { name: "Acme", street: "Meir 1", postalCode: "2000", city: "Antwerpen", vatNumber: "BE0987654394", buyerReference: "PO-4711" });
  await addClient(page, { name: "Brugge Bakery", street: "Markt 1", postalCode: "8000", city: "Brugge", vatNumber: "BE0202239951" });
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme").first().click();
  await expect(acme.getByText("Derived: 0208 0987654394.")).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await addProject(page, "Acme", "Website");
  await addProject(page, "Brugge Bakery", "Webshop");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "2:00", "Kick-off");
  await addTimeEntry(page, "2026-11-04", "1:00", "Product photos", "Webshop · Brugge Bakery");

  await finaliseInvoiceFor(page, "Acme", "2026-0001");
  await expect(page.getByLabel("Peppol", { exact: true })).toHaveText("Client can receive on Peppol as 0208:0987654394.");

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download XML" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Invoice-2026-0001.xml");
  const xml = await readFile(await download.path(), "utf8");
  for (const expected of [
    "<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>",
    "<cbc:ID>2026-0001</cbc:ID>",
    "<cbc:BuyerReference>PO-4711</cbc:BuyerReference>",
    '<cbc:EndpointID schemeID="0208">0123456749</cbc:EndpointID>',
    '<cbc:EndpointID schemeID="0208">0987654394</cbc:EndpointID>',
    "<cbc:ID>BE68539007547034</cbc:ID>",
    '<cbc:PayableAmount currencyID="EUR">242.00</cbc:PayableAmount>',
  ]) {
    expect(xml).toContain(expected);
  }

  const sending = page.getByRole("region", { name: "Peppol sending" });
  await expect(sending).toContainText("Not sent over Peppol.");
  await sending.getByRole("button", { name: "Send via Peppol" }).click();
  await expect(sending).toContainText("Sending since");
  await expect(sending.getByRole("button")).toHaveCount(0);
  await page.reload();
  await expect(sending).toContainText("Delivered since");
  await expect(sending.getByRole("list", { name: "Peppol history" }).getByRole("listitem")).toHaveText([/Sending$/, /Delivered$/]);

  await finaliseInvoiceFor(page, "Brugge Bakery", "2026-0002");
  await expect(page.getByLabel("Peppol", { exact: true })).toHaveText(
    "Client is not on Peppol: 0208:0202239951 was not found. Send the PDF yourself.",
  );
  await sending.getByRole("button", { name: "Send via Peppol" }).click();
  await expect(sending).toContainText(
    /Not on Peppol since .+\. The client cannot receive invoices over Peppol\. Send the PDF to the client yourself\./,
  );

  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("link", { name: /2026-0001 · Acme/ })).toContainText("Peppol: Delivered");
  await expect(page.getByRole("link", { name: /2026-0002 · Brugge Bakery/ })).toContainText("Peppol: Not on Peppol");
});
