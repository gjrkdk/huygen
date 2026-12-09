import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user adds a project for a client and changes its rate", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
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

  await page.getByLabel("New hourly rate for Website (EUR)").fill("-10");
  await page.getByRole("button", { name: "Change rate" }).click();
  await expect(page.getByLabel("New hourly rate for Website (EUR)")).toHaveAccessibleDescription(
    "An hourly rate cannot be negative.",
  );

  await page.getByLabel("New hourly rate for Website (EUR)").fill("110");
  await page.getByRole("button", { name: "Change rate" }).click();
  await expect(website).toContainText("€110.00 per hour");
});
