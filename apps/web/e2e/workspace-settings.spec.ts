import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user fills in the company details and the default VAT rate", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Default VAT rate (%)")).toHaveValue("21");
  await expect(page.getByLabel("Payment term (days)")).toHaveValue("30");

  await page.getByLabel("Country").fill("XX");
  await page.getByLabel("IBAN").fill("NL92ABNA0417164300");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByLabel("IBAN")).toHaveAccessibleDescription(/valid IBAN/);
  await expect(page.getByLabel("Company name")).toHaveAccessibleDescription("Enter the company name.");
  await expect(page.getByLabel("Country")).toHaveAccessibleDescription(/two-letter ISO code/);

  await page.getByLabel("Company name").fill("Acme Consulting B.V.");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country").fill("nl");
  await page.getByLabel("VAT number").fill("NL123456789B01");
  await page.getByLabel("Default VAT rate (%)").fill("9,5");
  await page.getByLabel("Legal name").fill("Acme Holding B.V.");
  await page.getByLabel("Chamber of Commerce number").fill("12345678");
  await page.getByLabel("IBAN").fill("nl91 abna 0417 1643 00");
  await page.getByLabel("BIC").fill("ABNANL2A");
  await page.getByLabel("Payment term (days)").fill("14");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Settings saved.");

  await page.reload();
  await expect(page.getByLabel("Company name")).toHaveValue("Acme Consulting B.V.");
  await expect(page.getByLabel("Country")).toHaveValue("NL");
  await expect(page.getByLabel("Default VAT rate (%)")).toHaveValue("9.5");
  await expect(page.getByLabel("IBAN")).toHaveValue("NL91ABNA0417164300");
  await expect(page.getByLabel("Payment term (days)")).toHaveValue("14");
});
