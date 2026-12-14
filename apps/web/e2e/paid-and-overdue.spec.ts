import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a sent invoice is open, overdue after its due date, and paid once marked as paid", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Payment" })).toHaveCount(0);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();
  const invoiceId = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByRole("list", { name: "Send history" }).getByRole("listitem")).toHaveCount(1);

  await page.getByRole("link", { name: "← Invoices" }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  const invoices = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  await expect(invoices.filter({ hasText: `${year}-0001` })).toContainText("Sent");
  await page.getByRole("link", { name: "Overdue", exact: true }).click();
  await expect(page.getByText("No overdue invoices.")).toBeVisible();

  const afterTheDueDate = `${year + 1}-12-31`;
  await page.goto(`/invoices?progress=overdue&today=${afterTheDueDate}`);
  await expect(invoices.filter({ hasText: `${year}-0001` })).toContainText("Overdue");

  await page.goto(`/invoices/${invoiceId}?today=${afterTheDueDate}`);
  await expect(page.getByText(/Overdue\. Invoice date/)).toBeVisible();
  await page.getByLabel("Payment date").fill(`${year + 1}-12-30`);
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByText("Paid in full on")).toBeVisible();
  await expect(page.getByText(/Paid\. Invoice date/)).toBeVisible();

  await page.goto(`/invoices?progress=overdue&today=${afterTheDueDate}`);
  await expect(page.getByText("No overdue invoices.")).toBeVisible();
  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect(invoices.filter({ hasText: `${year}-0001` })).toContainText("Paid");

  await page.goto(`/invoices/${invoiceId}?today=${afterTheDueDate}`);
  await page.getByRole("button", { name: "Undo payment" }).click();
  await expect(page.getByRole("button", { name: "Mark as paid" })).toBeVisible();
  await expect(page.getByText(/Overdue\. Invoice date/)).toBeVisible();
});
