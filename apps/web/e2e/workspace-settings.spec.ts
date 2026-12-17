import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user fills in the company details, the tax name and the default tax rate", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Default tax rate (%)")).toHaveValue("21");
  await expect(page.getByLabel("Tax name")).toHaveValue("VAT");
  await expect(page.getByLabel("Payment term (days)")).toHaveValue("30");

  await page.getByLabel("Country").fill("XX");
  await page.getByLabel("IBAN").fill("NL92ABNA0417164300");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("IBAN")).toHaveAccessibleDescription(/valid IBAN/);
  await expect(page.getByLabel("Company name")).toHaveAccessibleDescription("Enter the company name.");
  await expect(page.getByLabel("Country")).toHaveAccessibleDescription(/two-letter ISO code/);

  await page.getByLabel("Company name").fill("Acme Consulting B.V.");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country").fill("nl");
  await page.getByLabel("VAT number").fill("NL123456789B01");
  await page.getByLabel("Default tax rate (%)").fill("9,5");
  await page.getByLabel("Tax name").fill("BTW");
  await page.getByLabel("Legal name").fill("Acme Holding B.V.");
  await page.getByLabel("Company registration number").fill("12345678");
  await page.getByLabel("IBAN").fill("nl91 abna 0417 1643 00");
  await page.getByLabel("BIC").fill("ABNANL2A");
  await page.getByLabel("Payment term (days)").fill("14");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Company name")).toHaveValue("Acme Consulting B.V.");
  await expect(page.getByLabel("Country")).toHaveValue("NL");
  await expect(page.getByLabel("Default tax rate (%)")).toHaveValue("9.5");
  await expect(page.getByLabel("Tax name")).toHaveValue("BTW");
  await expect(page.getByLabel("Company registration number")).toHaveValue("12345678");
  await expect(page.getByLabel("IBAN")).toHaveValue("NL91ABNA0417164300");
  await expect(page.getByLabel("Payment term (days)")).toHaveValue("14");
});

test("an admin chooses to round time on invoices to the nearest quarter of an hour", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Round time on invoices")).toHaveValue("off");

  await page.getByLabel("Round time on invoices").selectOption({ label: "To 15 minutes" });
  await page.getByLabel("Rounding direction").selectOption({ label: "To the nearest step" });
  await page.getByRole("button", { name: "Save rounding" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rounding saved." })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Round time on invoices")).toHaveValue("15");
  await expect(page.getByLabel("Rounding direction")).toHaveValue("nearest");
});

test("an admin continues the numbering of a previous tool with a prefix of their own", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  const year = new Date().getFullYear();
  await expect(page.getByLabel("Invoice numbers")).toHaveValue("year");
  await expect(page.getByText(`The next finalised invoice gets number ${year}-0001.`)).toBeVisible();

  await page.getByLabel("Invoice numbers").selectOption({ label: "One series with a prefix of your own" });
  await page.getByLabel("Prefix").fill("INV 1");
  await page.getByLabel("Next number").fill("0");
  await page.getByRole("button", { name: "Save numbering" }).click();
  await expect(page.getByLabel("Prefix")).toHaveAccessibleDescription(/at least one letter/);
  await expect(page.getByLabel("Next number")).toHaveAccessibleDescription("Enter a whole number from 1 to 999999999.");

  await page.getByLabel("Prefix").fill("INV-");
  await page.getByLabel("Next number").fill("214");
  await page.getByRole("button", { name: "Save numbering" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Numbering saved." })).toBeVisible();
  await expect(page.getByText("The next finalised invoice gets number INV-0214.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Invoice numbers")).toHaveValue("prefix");
  await expect(page.getByLabel("Prefix")).toHaveValue("INV-");
});
