import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, password } from "./steps";

test("a client in yen has its rates, its draft and its invoice in yen", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Default currency")).toHaveValue("EUR");
  await page.getByLabel("Company name").fill("Studio");
  await page.getByLabel("Default currency").selectOption("USD");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Default currency")).toHaveValue("USD");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Tokyo KK");
  await page.getByLabel("Street").fill("1-1 Marunouchi");
  await page.getByLabel("Postal code").fill("100-0005");
  await page.getByLabel("City").fill("Tokyo");
  await page.getByLabel("Country (ISO code)").fill("JP");
  await page.getByRole("combobox", { name: "Currency", exact: true }).selectOption("JPY");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Tokyo KK" })).toContainText("JPY");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Tokyo KK" });
  await page.getByLabel("Name", { exact: true }).fill("App");
  await page.getByLabel("Hourly rate (JPY)").fill("15000.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByLabel("Hourly rate (JPY)")).toHaveAccessibleDescription("Enter the hourly rate in JPY, such as 9550.");
  await page.getByLabel("Hourly rate (JPY)").fill("15000");
  await page.getByRole("button", { name: "Add project" }).click();
  const app = page.getByRole("listitem").filter({ hasText: "App" }).first();
  await expect(app).toContainText("JP¥15,000 per hour");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-02", "1:30", "Design", "App · Tokyo KK");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Tokyo KK" });
  await page.getByLabel("From", { exact: true }).fill("2026-11-01");
  await page.getByLabel("To", { exact: true }).fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Tokyo KK" })).toBeVisible();
  await expect(page.getByText("Currency: JPY")).toBeVisible();
  await expect(page.getByRole("rowgroup", { name: "App at JP¥15,000" })).toContainText("JP¥22,500");

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: /^Invoice .* for Tokyo KK$/ })).toBeVisible();
  await expect(page.getByText("Currency: JPY")).toBeVisible();

  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Tokyo KK" })).toContainText("JP¥");
});

test("a Dutch invoice page and the invoice list write dollars with cents and yen without decimals in the app's English notation", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Company name").fill("Studio");
  await page.getByLabel("Default invoice language").selectOption({ label: "Dutch" });
  await page.getByLabel("Default currency").selectOption("USD");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  for (const [name, city, currency] of [["Boston Inc", "Boston", ""], ["Osaka KK", "Osaka", "JPY"]] as const) {
    const field = (label: string) => page.getByRole("textbox", { name: label, exact: true });
    await field("Name").fill(name);
    await field("Street").fill("1 Main Street");
    await field("Postal code").fill("1000");
    await field("City").fill(city);
    await field("Country (ISO code)").fill("US");
    if (currency) await page.getByRole("combobox", { name: "Currency", exact: true }).selectOption(currency);
    await page.getByRole("button", { name: "Add client" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText(currency || "USD");
  }

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  for (const [client, project, label, rate] of [
    ["Boston Inc", "Portal", "Hourly rate (USD)", "130"],
    ["Osaka KK", "App", "Hourly rate (JPY)", "15000"],
  ] as const) {
    await page.getByLabel("Client").selectOption({ label: client });
    await page.getByLabel("Name", { exact: true }).fill(project);
    await page.getByLabel(label).fill(rate);
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: project }).first()).toBeVisible();
  }

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-02", "2:00", "Portal work", "Portal · Boston Inc");
  await addTimeEntry(page, "2026-11-03", "1:30", "App work", "App · Osaka KK");

  const drafts = [
    { client: "Boston Inc", line: "Portal", rate: "US$130.00", subtotal: "US$260.00", total: "US$314.60" },
    { client: "Osaka KK", line: "App", rate: "JP¥15,000", subtotal: "JP¥22,500", total: "JP¥27,225" },
  ];
  for (const draft of drafts) {
    await page.getByRole("link", { name: "Invoices", exact: true }).click();
    await page.getByLabel("Client").selectOption({ label: draft.client });
    await page.getByLabel("From", { exact: true }).fill("2026-11-01");
    await page.getByLabel("To", { exact: true }).fill("2026-11-30");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page.getByRole("heading", { name: `Draft invoice for ${draft.client}` })).toBeVisible();
    await expect(page.getByText("Language: Dutch")).toBeVisible();
    const line = page.getByRole("rowgroup").filter({ hasText: draft.line });
    await expect(line).toContainText(draft.rate);
    await expect(line).toContainText(draft.subtotal);
    await expect(page.getByRole("definition").first()).toHaveText(draft.subtotal);
    await expect(page.getByRole("definition").last()).toHaveText(draft.total);
  }

  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Boston Inc" })).toContainText("US$314.60");
  await expect(page.getByRole("listitem").filter({ hasText: "Osaka KK" })).toContainText("JP¥27,225");
});
