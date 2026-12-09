import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user adds a client and sees it in the list", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByText("No clients yet.")).toBeVisible();

  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByLabel("Name")).toHaveAccessibleDescription("A client needs a name.");
  await expect(page.getByLabel("City")).toHaveAccessibleDescription("A client needs a city.");

  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("nl");
  await page.getByRole("button", { name: "Add client" }).click();

  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "A client needs" })).toHaveCount(0);
});
