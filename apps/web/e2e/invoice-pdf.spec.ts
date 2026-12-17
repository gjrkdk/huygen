import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { addTimeEntry, daysFromToday, shortDate } from "./steps";
import { extractText, getDocumentProxy } from "unpdf";

test("a user signs up, records time, makes a draft invoice and downloads it as a PDF", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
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
  await page.getByLabel("Default tax rate (%)").fill("21");
  await page.getByLabel("Tax name").fill("BTW");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("button", { name: "Add client" })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Rue Neuve 1");
  await page.getByLabel("Postal code").fill("1000");
  await page.getByLabel("City").fill("Brussels");
  await page.getByLabel("Country (ISO code)").fill("BE");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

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

  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByRole("term").filter({ hasText: "VAT 21% over €238.75" })).toBeVisible();

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("draft-invoice-2026-11-01-2026-11-30.pdf");

  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await download.path())));
  const { text } = await extractText(pdf, { mergePages: true });
  for (const expected of [
    "DRAFT",
    "Studio Huygens",
    "Belgium",
    "Acme",
    "Website 2:30 h €95.50 21% €238.75",
    "Subtotal €238.75",
    "VAT 21% over €238.75 €50.14",
    "Total €288.89",
    "3 Nov 2026 Kick-off 1:30",
    "10 Nov 2026 Design review 1:00",
  ]) {
    expect(text).toContain(expected);
  }

  expect(text).toContain(`Invoice date ${shortDate(daysFromToday(0))}`);
  expect(text).toContain(`Please pay within 30 days, by ${shortDate(daysFromToday(30))}.`);
});
