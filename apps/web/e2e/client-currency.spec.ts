import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a client's currency changes with its rates, time and draft after a confirmation, until it has a finalised invoice", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-02", "2:00", "Design");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From", { exact: true }).fill("2026-11-01");
  await page.getByLabel("To", { exact: true }).fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const draftUrl = page.url();

  await page.getByRole("link", { name: "Clients" }).click();
  const client = page.getByRole("listitem").filter({ hasText: "Acme" });
  await client.getByText("Acme").first().click();
  await client.getByRole("combobox", { name: "Currency", exact: true }).selectOption("USD");
  await client.getByRole("button", { name: "Save client" }).click();
  await expect(client).toContainText(
    "Change the currency to USD? 1 rate, 1 unbilled time entry and 1 open draft change to USD with the same numbers: nothing is converted.",
  );
  await client.getByRole("button", { name: "Yes, change currency and save" }).click();
  await expect(client.locator("summary")).toContainText("USD");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" }).first()).toContainText("$95.50 per hour");

  await page.goto(draftUrl);
  await expect(page.getByText("Currency: USD")).toBeVisible();
  await expect(page.getByRole("rowgroup", { name: "Website at US$95.50" })).toContainText("US$191.00");
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: /^Invoice .* for Acme$/ })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await client.getByText("Acme").first().click();
  await client.getByRole("combobox", { name: "Currency", exact: true }).selectOption("EUR");
  await client.getByRole("button", { name: "Save client" }).click();
  await expect(client.getByRole("alert")).toHaveText(
    "The currency of this client cannot be changed: it has a finalised invoice or credit note, and those keep their currency.",
  );
  await expect(client.locator("summary")).toContainText("USD");
});
