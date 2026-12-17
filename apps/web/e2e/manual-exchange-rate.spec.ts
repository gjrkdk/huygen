import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, password } from "./steps";

test("without a rate for a date before the ECB's history, finalising asks for the rate by hand and the invoice records it", async ({ page }) => {
  await page.clock.setFixedTime("2026-08-31T12:00:00Z");
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Company name").fill("Studio");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Grachten BV");
  await page.getByLabel("Street").fill("Herengracht 1");
  await page.getByLabel("Postal code").fill("1015 BA");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("combobox", { name: "Currency", exact: true }).selectOption("USD");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Grachten BV" })).toContainText("USD");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Grachten BV" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (USD)").fill("120");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" }).first()).toBeVisible();

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-08-03", "2:00", "Design", "Website · Grachten BV");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Grachten BV" });
  await page.getByLabel("From", { exact: true }).fill("2026-08-01");
  await page.getByLabel("To", { exact: true }).fill("2026-08-31");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Grachten BV" })).toBeVisible();

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByText(/Huygen has no ECB reference rate for .* and could not get one from the ECB/)).toBeVisible();
  await expect(page.getByRole("link", { name: "the ECB's reference rate page" })).toHaveAttribute(
    "href",
    "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
  );

  await page.getByLabel("1 EUR in USD").fill("0");
  await page.getByRole("button", { name: "Finalise at this rate" }).click();
  await expect(page.getByLabel("1 EUR in USD")).toHaveAccessibleDescription("Enter 1 EUR in USD as a positive number, such as 1.0914.");

  await page.getByLabel("1 EUR in USD").fill("1,1305");
  await page.getByRole("button", { name: "Finalise at this rate" }).click();
  await expect(page.getByRole("heading", { name: /^Invoice .* for Grachten BV$/ })).toBeVisible();
  await expect(page.getByText(/VAT in EUR at 1 EUR = 1\.1305 USD, rate entered by hand for/)).toBeVisible();
  await expect(page.getByRole("definition").last()).toHaveText("€44.58");
});
