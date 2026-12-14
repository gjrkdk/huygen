import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a user marks a finalised invoice as sent and sees every send", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("button", { name: "Mark as sent" })).toHaveCount(0);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();
  await expect(page.getByText("Not sent yet.")).toBeVisible();

  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("list", { name: "Send history" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Mark as sent" }).click();
  const sends = page.getByRole("list", { name: "Send history" }).getByRole("listitem");
  await expect(sends).toHaveCount(2);
  await expect(sends.first()).toContainText("Marked as sent by hand");

  await page.getByRole("link", { name: "← Invoices" }).click();
  await expect(
    page.getByRole("list", { name: "Invoices" }).getByRole("listitem").filter({ hasText: `${year}-0001` }),
  ).toContainText("Sent");
});
