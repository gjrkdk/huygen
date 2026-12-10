import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a user credits a finalised invoice and invoices its freed time again", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");

  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();

  await page.getByRole("button", { name: "Credit invoice" }).click();
  await page.getByRole("button", { name: "Yes, credit" }).click();

  await expect(page.getByRole("heading", { name: `Credit note ${year}-0002 for Acme` })).toBeVisible();
  await expect(page.getByText("-€173.33").first()).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe(`credit-note-${year}-0002.pdf`);

  await page.getByRole("link", { name: `invoice ${year}-0001` }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();
  await expect(page.getByRole("link", { name: `credit note ${year}-0002` })).toBeVisible();
  await expect(page.getByText("Kick-off")).toBeVisible();
  await expect(page.getByRole("button", { name: "Credit invoice" })).toHaveCount(0);

  await page.getByRole("link", { name: "← Invoices" }).click();
  const invoices = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  await expect(invoices.filter({ hasText: `${year}-0002` })).toContainText("Credit note");
  await expect(invoices.filter({ hasText: `${year}-0001` })).toContainText("Credited");

  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByText("Kick-off")).toBeVisible();
});
