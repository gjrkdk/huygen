import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { addTimeEntry, editClient, signUpWithProject } from "./steps";

async function finaliseInvoice(page: Page, from: string, to: string) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\?today=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
  await draftForm.getByLabel("From").fill(from);
  await draftForm.getByLabel("To").fill(to);
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
}

test("an agency emails an invoice with a line of its own, sees it go overdue, marks it as paid, and marks a credit note as sent by hand", async ({ page }) => {
  const billing = `billing-${randomUUID()}@acme.example`;
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await editClient(page, "Acme", (acme) => acme.getByLabel("Invoice email addresses (optional)").fill(billing));

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-12-02", "2:00", "Review");

  await finaliseInvoice(page, "2026-11-01", "2026-11-30");
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();
  await expect(page.getByText("Not sent yet.")).toBeVisible();
  const invoiceUrl = new URL(page.url()).pathname;

  const email = page.getByRole("region", { name: "Email" });
  await expect(email.getByLabel("Recipients")).toHaveValue(billing);
  await email.getByLabel("Extra line (optional)").fill("Thank you for a good start.");
  await email.getByRole("button", { name: "Send email" }).click();
  const sends = page.getByRole("list", { name: "Send history" }).getByRole("listitem");
  await expect(sends).toHaveCount(1);
  await expect(sends.first()).toContainText(`Sent by email to ${billing}`);
  await expect(email.getByRole("status")).toHaveText(`Sent to ${billing}.`);

  const sent = await emailsTo(billing);
  expect(sent).toHaveLength(1);
  const [{ raw, text }] = sent as [(typeof sent)[number]];
  expect(raw).toContain("Subject: Invoice 2026-0001");
  expect(raw).toContain("filename=Invoice-2026-0001.pdf");
  expect(text).toContain("Please find attached invoice 2026-0001 for €173.33, due on 8 January 2027.\n\nThank you for a good start.\n\nKind regards,");
  expect(text).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));

  await page.getByRole("link", { name: "← Invoices" }).click();
  const invoices = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  await expect(invoices.filter({ hasText: "2026-0001" })).toContainText("Sent");
  await page.getByRole("link", { name: "Overdue", exact: true }).click();
  await expect(page.getByText("No overdue invoices.")).toBeVisible();

  await finaliseInvoice(page, "2026-12-01", "2026-12-31");
  await expect(page.getByRole("heading", { name: "Invoice 2026-0002 for Acme" })).toBeVisible();
  await page.getByRole("button", { name: "Credit invoice" }).click();
  await page.getByRole("button", { name: "Yes, credit" }).click();
  await expect(page.getByRole("heading", { name: "Credit note 2026-0003 for Acme" })).toBeVisible();
  await expect(page.getByText("Not sent yet.")).toBeVisible();
  await page.getByRole("button", { name: "Mark as sent" }).click();
  const creditNoteSends = page.getByRole("list", { name: "Send history" }).getByRole("listitem");
  await expect(creditNoteSends).toHaveCount(1);
  await expect(creditNoteSends.first()).toContainText("Marked as sent by hand");
  await page.getByRole("link", { name: "← Invoices" }).click();
  await expect(invoices.filter({ hasText: "2026-0003" })).toContainText("Sent");
  const creditNoteTotal = invoices.filter({ hasText: "2026-0003" }).getByText("-€231.11");
  const linesOfTheTotal = await creditNoteTotal.evaluate((amount) => {
    const text = document.createRange();
    text.selectNodeContents(amount);
    return new Set([...text.getClientRects()].map((line) => line.top)).size;
  });
  expect(linesOfTheTotal).toBe(1);

  await page.clock.setFixedTime("2027-02-15T12:00:00Z");
  await page.goto("/invoices");
  await page.getByRole("link", { name: "Overdue", exact: true }).click();
  await expect(invoices).toHaveCount(1);
  await expect(invoices.filter({ hasText: "2026-0001" })).toContainText("Overdue");
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(invoices.filter({ hasText: "2026-0001" })).toBeVisible();

  await page.goto(invoiceUrl);
  await expect(page.getByText(/Overdue\. Invoice date 9 Dec 2026/)).toBeVisible();
  await page.getByLabel("Payment date").fill("2027-02-12");
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByText(/Paid\. Invoice date/)).toBeVisible();

  await page.getByRole("link", { name: "← Invoices" }).click();
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await expect(page.getByText("No open invoices.")).toBeVisible();
  await page.getByRole("link", { name: "Overdue", exact: true }).click();
  await expect(page.getByText("No overdue invoices.")).toBeVisible();
  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect(invoices.filter({ hasText: "2026-0001" })).toContainText("Paid");
});
