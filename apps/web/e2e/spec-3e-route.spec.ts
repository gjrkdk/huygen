import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { addTimeEntry, password, setFakeEcb } from "./steps";

async function pdfTextOf(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloading;
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await download.path())));
  return (await extractText(pdf, { mergePages: true })).text.replace(/\s+/g, " ");
}

async function createDraft(page: Page, from: string, to: string) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
  await draftForm.getByLabel("From").fill(from);
  await draftForm.getByLabel("To").fill(to);
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
}

test("a Dutch agency bills a client in dollars with the VAT in euro at the ECB rate, and types the rate by hand when the ECB is down", async ({ page }) => {
  await setFakeEcb("up");
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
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
  await page.getByLabel("Default currency").selectOption("GBP");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await expect(acme.locator("summary")).toContainText("GBP");

  await acme.getByText("Acme").first().click();
  await acme.getByRole("combobox", { name: "Currency", exact: true }).selectOption("USD");
  await acme.getByRole("button", { name: "Save client" }).click();
  await expect(acme).toContainText("Change the currency to USD? No rates, unbilled time entries or open drafts change with it.");
  await acme.getByRole("button", { name: "Yes, change currency and save" }).click();
  await expect(acme.locator("summary")).toContainText("USD");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (USD)").fill("120");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" }).first()).toContainText("$120.00 per hour");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-02", "2:00", "Design");
  await addTimeEntry(page, "2026-11-03", "1:30", "Build");

  await createDraft(page, "2026-11-01", "2026-11-30");
  await expect(page.getByText("Currency: USD")).toBeVisible();
  await expect(page.getByRole("rowgroup", { name: "Website at US$120.00" })).toContainText("US$420.00");
  await expect(page.getByText("VAT in EUR, estimated at 1 EUR = 1.1652 USD, ECB rate of 9 Dec 2026")).toBeVisible();
  await expect(page.getByRole("definition").last()).toHaveText("€75.70");
  expect(await pdfTextOf(page)).toContain("VAT in EUR at 1 EUR = 1.1652 USD, estimate at the ECB reference rate of 9 Dec 2026 €75.70");

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();
  await expect(page.getByText("VAT in EUR at 1 EUR = 1.1652 USD, ECB rate of 9 Dec 2026")).toBeVisible();
  await expect(page.getByRole("definition").last()).toHaveText("€75.70");

  const finalised = await pdfTextOf(page);
  expect(finalised).not.toMatch(/[\u2013\u2014]/);
  for (const expected of [
    "INVOICE",
    "Invoice number 2026-0001",
    "Invoice date 9 Dec 2026",
    "Website 3:30 h US$120.00 21% US$420.00",
    "Subtotal US$420.00",
    "Total US$508.20",
    "VAT in EUR at 1 EUR = 1.1652 USD, ECB reference rate of 9 Dec 2026 €75.70",
  ]) {
    expect(finalised).toContain(expected);
  }

  await page.getByRole("link", { name: "Clients" }).click();
  await acme.getByText("Acme").first().click();
  await acme.getByRole("combobox", { name: "Currency", exact: true }).selectOption("EUR");
  await acme.getByRole("button", { name: "Save client" }).click();
  await expect(acme.getByRole("alert")).toHaveText(
    "The currency of this client cannot be changed: it has a finalised invoice or credit note, and those keep their currency.",
  );
  await expect(acme.locator("summary")).toContainText("USD");

  await setFakeEcb("down");
  await page.clock.setFixedTime("2026-12-21T12:00:00Z");
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-12-14", "1:00", "Follow-up");

  await createDraft(page, "2026-12-01", "2026-12-31");
  await expect(page.getByText("VAT in EUR, estimated at 1 EUR = 1.1652 USD, ECB rate of 11 Dec 2026")).toBeVisible();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByText("Huygen has no ECB reference rate for 21 Dec 2026 and could not get one from the ECB")).toBeVisible();
  await page.getByLabel("1 EUR in USD").fill("1.17");
  await page.getByRole("button", { name: "Finalise at this rate" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0002 for Acme" })).toBeVisible();
  await expect(page.getByText("VAT in EUR at 1 EUR = 1.17 USD, rate entered by hand for 21 Dec 2026")).toBeVisible();
  await expect(page.getByRole("definition").last()).toHaveText("€21.54");

  const byHand = await pdfTextOf(page);
  expect(byHand).not.toMatch(/[\u2013\u2014]/);
  expect(byHand).toContain("VAT in EUR at 1 EUR = 1.17 USD, rate entered by hand for 21 Dec 2026 €21.54");

  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  const invoices = page.getByRole("listitem").filter({ hasText: "Acme" });
  await expect(invoices.filter({ hasText: "2026-0001" })).toContainText("US$508.20");
  await expect(invoices.filter({ hasText: "2026-0002" })).toContainText("US$145.20");
});
