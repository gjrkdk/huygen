import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
}

test("a user gives a client invoice email addresses and turns on the e-invoice attachment", async ({ page }) => {
  await signUp(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Clients" }).click();

  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByLabel("Invoice email addresses (optional)").fill("billing@acme.example");
  await page.getByRole("button", { name: "Add client" }).click();

  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme", { exact: true }).click();
  await expect(acme.getByLabel("Invoice email addresses (optional)")).toHaveValue("billing@acme.example");
  await expect(acme.getByLabel("Attach the e-invoice to emails")).not.toBeChecked();

  await acme.getByLabel("Invoice email addresses (optional)").fill("billing@acme.example\nbilling");
  await acme.getByRole("button", { name: "Save client" }).click();
  await expect(acme.getByLabel("Invoice email addresses (optional)")).toHaveAccessibleDescription(
    "Enter each invoice email address as an email address, such as billing@example.com.",
  );

  await acme.getByLabel("Invoice email addresses (optional)").fill("billing@acme.example\nap@acme.example");
  await acme.getByLabel("Attach the e-invoice to emails").check();
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await acme.getByRole("button", { name: "Save client" }).click();
  await saved;

  await page.reload();
  await page.getByRole("listitem").filter({ hasText: "Acme" }).getByText("Acme", { exact: true }).click();
  await expect(acme.getByLabel("Invoice email addresses (optional)")).toHaveValue("billing@acme.example\nap@acme.example");
  await expect(acme.getByLabel("Attach the e-invoice to emails")).toBeChecked();
});

test("a user changes the workspace's invoice email address, which starts as their login address", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await signUp(page, email);
  await page.getByRole("link", { name: "Settings" }).click();
  const address = page.getByLabel("Invoice email address");
  await expect(address).toHaveValue(email);

  await page.getByLabel("Company name").fill("Acme Consulting B.V.");
  await address.fill("invoices");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(address).toHaveAccessibleDescription("Enter an email address, such as billing@example.com.");

  await address.fill("invoices@acme.example");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.reload();
  await expect(address).toHaveValue("invoices@acme.example");
});
