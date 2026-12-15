import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a user emails a finalised invoice to the client's addresses, and sees why when it fails", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Clients" }).click();
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await acme.getByText("Acme", { exact: true }).click();
  await acme.getByLabel("Invoice email addresses (optional)").fill("billing@acme.example");
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await acme.getByRole("button", { name: "Save client" }).click();
  await saved;

  await page.getByRole("link", { name: "Time" }).click();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("button", { name: "Send email" })).toHaveCount(0);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  const number = `${new Date().getFullYear()}-0001`;
  await expect(page.getByRole("heading", { name: `Invoice ${number} for Acme` })).toBeVisible();

  const email = page.getByRole("region", { name: "Email" });
  await expect(email.getByLabel("Recipients")).toHaveValue("billing@acme.example");
  const preview = email.getByRole("definition");
  await expect(preview.filter({ hasText: "invoices@huygen.example" })).toBeVisible();
  await expect(preview.filter({ hasText: `Invoice ${number}` })).toBeVisible();
  await expect(preview.filter({ hasText: `Invoice-${number}.pdf` })).toBeVisible();
  await expect(email.getByLabel("Email text")).toContainText(`Please find attached invoice ${number} for €`);

  await email.getByLabel("Recipients").fill("");
  await expect(email.getByRole("button", { name: "Send email" })).toBeDisabled();

  await email.getByLabel("Recipients").fill("refused@example.com");
  await email.getByRole("button", { name: "Send email" }).click();
  await expect(email.getByRole("alert")).toHaveText("The email could not be sent: 550 Mailbox unavailable: refused@example.com");
  await expect(page.getByText("Not sent yet.")).toBeVisible();

  await email.getByLabel("Recipients").fill("billing@acme.example, ap@acme.example");
  await email.getByLabel("Extra line (optional)").fill("Thank you for a good start.");
  await expect(email.getByLabel("Email text")).toContainText("Thank you for a good start.");
  await email.getByRole("button", { name: "Send email" }).click();
  const sends = page.getByRole("list", { name: "Send history" }).getByRole("listitem");
  await expect(sends).toHaveCount(1);
  await expect(sends.first()).toContainText("Sent by email to billing@acme.example, ap@acme.example");
  await expect(email.getByRole("status")).toHaveText("Sent to billing@acme.example, ap@acme.example.");
  await expect(email.getByLabel("Recipients")).toHaveValue("billing@acme.example");
  await expect(email.getByLabel("Extra line (optional)")).toHaveValue("");

  await page.getByRole("link", { name: "← Invoices" }).click();
  await expect(page.getByRole("list", { name: "Invoices" }).getByRole("listitem").filter({ hasText: number })).toContainText("Sent");
});
