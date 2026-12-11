import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { addTimeEntry, signUpWithProject } from "./steps";

async function bytesOf(download: Download) {
  return new Uint8Array(await readFile(await download.path()));
}

async function downloadPdf(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  return downloading;
}

async function textOf(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes.slice());
  return (await extractText(pdf, { mergePages: true })).text;
}

async function createDraft(page: Page) {
  await page.getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
  await draftForm.getByLabel("From").fill("2026-11-01");
  await draftForm.getByLabel("To").fill("2026-11-30");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
}

test("a user walks the whole route: invoice settings, a changed draft with a discount, finalising, a stable PDF, a credit note and invoicing the freed time again", async ({
  page,
}) => {
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByLabel("Company name").fill("Studio Huygens");
  await page.getByLabel("Street").fill("Prinsengracht 2");
  await page.getByLabel("Postal code").fill("1016 GA");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country").fill("NL");
  await page.getByLabel("VAT number").fill("NL123456789B01");
  await page.getByLabel("Legal name").fill("Studio Huygens B.V.");
  await page.getByLabel("Company registration number").fill("12345678");
  await page.getByLabel("IBAN").fill("NL91ABNA0417164300");
  await page.getByLabel("BIC").fill("ABNANL2A");
  await page.getByLabel("Payment term (days)").fill("14");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-10", "1:00", "Design review");

  await createDraft(page);

  await page.getByRole("rowgroup", { name: "Website at €95.50" }).getByRole("button", { name: "Edit line" }).click();
  const changeForm = page.getByRole("form", { name: "Change Website" });
  await changeForm.getByLabel("Hours").fill("2:00");
  await changeForm.getByLabel("Rate (EUR)").fill("100");
  await changeForm.getByRole("button", { name: "Save line" }).click();
  const changed = page.getByRole("rowgroup", { name: "Website at €100.00" });
  await expect(changed.getByRole("row").first().getByRole("cell")).toHaveText([
    "Websiteedited, was 2:30 at €95.50",
    "2:00 h",
    "€100.00",
    "21%",
    "€200.00",
  ]);

  const addLine = page.getByRole("form", { name: "Add a line" });
  await addLine.getByLabel("Description").fill("Discount");
  await addLine.getByLabel("Quantity").fill("1");
  await addLine.getByLabel("Unit price (EUR)").fill("-20");
  await addLine.getByRole("button", { name: "Add line" }).click();
  await expect(page.getByRole("definition")).toHaveText(["€180.00", "€37.80", "€217.80"]);

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();

  const first = await downloadPdf(page);
  const second = await downloadPdf(page);
  expect(first.suggestedFilename()).toBe("invoice-2026-0001.pdf");
  const invoiceBytes = await bytesOf(first);
  expect(await bytesOf(second)).toEqual(invoiceBytes);
  const invoiceText = await textOf(invoiceBytes);
  expect(invoiceText).not.toMatch(/[\u2013\u2014]/);
  expect(invoiceText).not.toContain("DRAFT");
  for (const expected of [
    "Invoice number 2026-0001",
    "Invoice date 9 Dec 2026",
    "Due date 23 Dec 2026",
    "Studio Huygens B.V.",
    "Company registration number 12345678",
    "IBAN NL91 ABNA 0417 1643 00",
    "BIC ABNANL2A",
    "Please pay within 14 days, by 23 Dec 2026, quoting invoice number 2026-0001.",
    "€200.00",
    "-€20.00",
    "Subtotal €180.00",
    "VAT 21% over €180.00 €37.80",
    "Total €217.80",
  ]) {
    expect(invoiceText).toContain(expected);
  }

  await page.getByRole("button", { name: "Credit invoice" }).click();
  await page.getByRole("button", { name: "Yes, credit" }).click();
  await expect(page.getByRole("heading", { name: "Credit note 2026-0002 for Acme" })).toBeVisible();
  const creditDownload = await downloadPdf(page);
  expect(creditDownload.suggestedFilename()).toBe("credit-note-2026-0002.pdf");
  const creditText = await textOf(await bytesOf(creditDownload));
  for (const expected of [
    "CREDIT NOTE",
    "Credit note number 2026-0002",
    "Credits invoice 2026-0001",
    "This credit note credits invoice 2026-0001 of 9 Dec 2026 in full.",
    "-€200.00",
    "€20.00",
    "VAT 21% over -€180.00",
    "-€37.80",
    "-€217.80",
  ]) {
    expect(creditText).toContain(expected);
  }

  await page.getByRole("link", { name: "invoice 2026-0001" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();
  await expect(page.getByRole("link", { name: "credit note 2026-0002" })).toBeVisible();

  await createDraft(page);
  const again = page.getByRole("rowgroup", { name: "Website at €95.50" });
  await expect(again.getByRole("row").first().getByRole("cell")).toHaveText(["Website", "2:30 h", "€95.50", "21%", "€238.75"]);
  await expect(again.getByRole("row").filter({ hasText: "Kick-off" })).toBeVisible();
  await expect(again.getByRole("row").filter({ hasText: "Design review" })).toBeVisible();
  await expect(page.getByRole("definition")).toHaveText(["€238.75", "€50.14", "€288.89"]);
});
