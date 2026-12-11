import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { addTimeEntry, password } from "./steps";

async function saveAcme(page: Page, change: (acme: Locator) => Promise<unknown>) {
  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme").first().click();
  await change(acme);
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await acme.getByRole("button", { name: "Save client" }).click();
  await saved;
}

test("a user invoices a business in another EU country under the suggested reverse charge, which cannot be finalised without the client's VAT number", async ({ page }) => {
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByLabel("Company name").fill("Studio Huygens");
  await page.getByLabel("Street").fill("Prinsengracht 2");
  await page.getByLabel("Postal code").fill("1016 GA");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country").fill("NL");
  await page.getByLabel("VAT number").fill("NL123456789B01");
  await page.getByLabel("Tax name").fill("BTW");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Friedrichstraße 1");
  await page.getByLabel("Postal code").fill("10117");
  await page.getByLabel("City").fill("Berlin");
  await page.getByLabel("Country (ISO code)").fill("DE");
  await page.getByLabel("VAT number (optional)").fill("DE123456789");
  await page.getByRole("button", { name: "Add client" }).click();
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await expect(acme.getByText("Acme · Reverse charge")).toBeVisible();
  await acme.getByText("Acme").first().click();
  await expect(acme.getByText("Suggested tax treatment: Reverse charge.")).toBeVisible();
  const viesCheck = acme.getByRole("region", { name: "VIES check" });
  for (const detail of ["Valid", "WAPIDE123456789", "ACME GMBH", "10117 BERLIN"]) {
    await expect(viesCheck).toContainText(detail);
  }

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-10", "1:00", "Design review");

  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
  await draftForm.getByLabel("From").fill("2026-11-01");
  await draftForm.getByLabel("To").fill("2026-11-30");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const draftUrl = page.url();
  const tax = page.getByLabel("Tax", { exact: true });
  for (const detail of ["Reverse charge", "Your VAT number NL123456789B01", "Client VAT number DE123456789"]) {
    await expect(tax).toContainText(detail);
  }
  await expect(page.getByRole("columnheader", { name: "BTW" })).toBeVisible();
  await expect(page.getByRole("definition")).toHaveText(["€238.75", "€0.00", "€238.75"]);

  await saveAcme(page, (client) => client.getByLabel("VAT number (optional)").fill(""));
  await expect(acme.getByText("Acme · Standard")).toBeVisible();
  await page.goto(draftUrl);
  await expect(page.getByRole("definition")).toHaveText(["€238.75", "€50.14", "€288.89"]);

  await saveAcme(page, (client) => client.getByLabel("Tax treatment").selectOption("reverse_charge"));
  await page.goto(draftUrl);
  await expect(page.getByText("which by law carries the client's VAT number, and the client has none")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalise", exact: true })).toBeDisabled();

  await saveAcme(page, async (client) => {
    await client.getByLabel("VAT number (optional)").fill("DE123456789");
    await client.getByLabel("Tax treatment").selectOption("");
  });
  await expect(acme.getByText("Acme · Reverse charge")).toBeVisible();
  await page.goto(draftUrl);
  await expect(page.getByText("which by law carries the client's VAT number")).toHaveCount(0);
  await expect(page.getByRole("definition")).toHaveText(["€238.75", "€0.00", "€238.75"]);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("invoice-2026-0001.pdf");
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await download.path())));
  const text = (await extractText(pdf, { mergePages: true })).text.replace(/\s+/g, " ");
  expect(text).not.toMatch(/[\u2013\u2014]/);
  for (const expected of [
    "Invoice number 2026-0001",
    "Studio Huygens",
    "VAT NL123456789B01",
    "Friedrichstraße 1",
    "10117 Berlin",
    "Germany",
    "VAT DE123456789",
    "Price BTW Amount",
    "Subtotal €238.75",
    "Reverse charge €0.00",
    "Total €238.75",
  ]) {
    expect(text).toContain(expected);
  }
  expect(text).not.toContain("21%");
});
