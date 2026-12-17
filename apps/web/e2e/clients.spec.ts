import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user adds a client and sees it in the list", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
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

  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme").click();
  await acme.getByLabel("VAT number (optional)").fill("NL987654321B01");
  await acme.getByLabel("Payment term in days (optional)").fill("two weeks");
  await acme.getByRole("button", { name: "Save client" }).click();
  await expect(acme.getByLabel("Payment term in days (optional)")).toHaveAccessibleDescription(
    "Enter a payment term in whole days, from 0 to 365.",
  );
  await acme.getByLabel("Payment term in days (optional)").fill("14");
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await acme.getByRole("button", { name: "Save client" }).click();
  await saved;

  await page.reload();
  await page.getByRole("listitem").filter({ hasText: "Acme" }).getByText("Acme").click();
  await expect(acme.getByLabel("VAT number (optional)")).toHaveValue("NL987654321B01");
  await expect(acme.getByLabel("Payment term in days (optional)")).toHaveValue("14");
});

test("a user fixes a client's tax treatment and returns to the suggestion", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.goto("/clients");
  await page.getByLabel("Name").fill("Clinic");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();

  const clinic = page.getByRole("listitem").filter({ hasText: "Clinic" });
  await expect(clinic.getByText("Clinic · Standard")).toBeVisible();
  await clinic.getByText("Clinic").click();
  await expect(clinic.getByLabel("Tax treatment")).toHaveValue("");
  await expect(clinic.getByRole("option", { name: "Suggested (Standard)" })).toBeAttached();
  await clinic.getByLabel("Tax treatment").selectOption("exempt");
  await clinic.getByLabel("Exemption reason").fill("Medical care");
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await clinic.getByRole("button", { name: "Save client" }).click();
  await saved;

  await page.reload();
  await expect(clinic.getByText("Clinic · Exempt")).toBeVisible();
  await clinic.getByText("Clinic").click();
  await expect(clinic.getByLabel("Tax treatment")).toHaveValue("exempt");
  await expect(clinic.getByLabel("Exemption reason")).toHaveValue("Medical care");

  await clinic.getByLabel("Tax treatment").selectOption("");
  const cleared = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await clinic.getByRole("button", { name: "Save client" }).click();
  await cleared;
  await page.reload();
  await expect(clinic.getByText("Clinic · Standard")).toBeVisible();
});
