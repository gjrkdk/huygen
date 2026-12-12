import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, editClient, signUpWithProject } from "./steps";

test("a client's invoice language goes on its draft and stays on the finalised invoice", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Default invoice language")).toHaveValue("en");
  await page.getByLabel("Company name").fill("Studio");
  await page.getByLabel("Default invoice language").selectOption({ label: "Dutch" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Default invoice language")).toHaveValue("nl");

  await page.getByRole("link", { name: "Time" }).click();
  await addTimeEntry(page, "2026-11-02", "1:00", "Kick-off");
  await editClient(page, "Acme", (client) => client.getByLabel("Invoice language").selectOption({ label: "German" }));
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toContainText("German");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByText("Language: German")).toBeVisible();
  const draftUrl = page.url();

  await editClient(page, "Acme", (client) => client.getByLabel("Invoice language").selectOption({ label: "French" }));
  await page.goto(draftUrl);
  await expect(page.getByText("Language: French")).toBeVisible();

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: /^Invoice .* for Acme$/ })).toBeVisible();
  await editClient(page, "Acme", (client) => client.getByLabel("Invoice language").selectOption({ label: "English" }));
  await page.goto(draftUrl);
  await expect(page.getByText("Language: French")).toBeVisible();
});
