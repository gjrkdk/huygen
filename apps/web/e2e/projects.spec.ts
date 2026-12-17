import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test.use({ timezoneId: "Europe/Amsterdam" });

test("a user adds a project for a client and gives it new rates with a start date, today being their local date", async ({
  page,
}) => {
  await page.clock.setFixedTime("2025-12-31T23:30:00Z");
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByText("No projects yet.")).toBeVisible();

  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAccessibleDescription("A project needs a name.");

  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByRole("button", { name: "Add project" }).click();
  const website = page.getByRole("listitem").filter({ hasText: "Website" });
  await expect(website).toContainText("Acme");
  await expect(website).toContainText("€95.50 per hour");

  const history = page.getByRole("list", { name: "Rate history of Website" });
  await expect(history.getByRole("listitem")).toHaveText(["€95.50 per hour from 1 Jan 2026 (applies today)"]);
  await expect(page.getByLabel("New rate for Website starts on")).toHaveValue("2026-01-01");

  await page.getByLabel("New hourly rate for Website (EUR)").fill("-10");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(page.getByLabel("New hourly rate for Website (EUR)")).toHaveAccessibleDescription(
    "An hourly rate cannot be negative.",
  );

  await page.getByLabel("New hourly rate for Website (EUR)").fill("110");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(website).toContainText("€110.00 per hour");
  await expect(history.getByRole("listitem")).toHaveText(["€110.00 per hour from 1 Jan 2026 (applies today)"]);

  await page.getByLabel("New hourly rate for Website (EUR)").fill("80");
  await page.getByLabel("New rate for Website starts on").fill("2025-06-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(history.getByRole("listitem")).toHaveText([
    "€110.00 per hour from 1 Jan 2026 (applies today)",
    "€80.00 per hour from 1 Jun 2025",
  ]);
  await expect(website).toContainText("€110.00 per hour");
  await expect(page.getByLabel("New rate for Website starts on")).toHaveValue("2026-01-01");
});
