import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Download } from "@playwright/test";
import { addTimeEntry, editClient, signUpWithProject } from "./steps";

async function bytesOf(download: Download) {
  return readFile(await download.path());
}

test("a user finalises a draft, which gets a number and keeps the same PDF", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download XML" })).toHaveCount(0);

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();

  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Finalise", exact: true })).toHaveCount(0);

  const downloads = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const downloading = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download PDF" }).click();
    downloads.push(await downloading);
  }
  expect(downloads[0]!.suggestedFilename()).toBe(`invoice-${year}-0001.pdf`);
  expect(await bytesOf(downloads[1]!)).toEqual(await bytesOf(downloads[0]!));

  const downloadingXml = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download XML" }).click();
  const xml = await downloadingXml;
  expect(xml.suggestedFilename()).toBe(`invoice-${year}-0001.xml`);
  expect((await bytesOf(xml)).toString("utf8")).toContain(`<cbc:ID>${year}-0001</cbc:ID>`);

  await page.getByRole("link", { name: "← Invoices" }).click();
  const invoice = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  await expect(invoice).toContainText(`${year}-0001`);
  await expect(invoice).toContainText("Acme");
  await expect(invoice).toContainText("Finalised");
  await expect(invoice).toContainText("€173.33");
});

test("a user is warned that an earlier dated draft gets a later number, and can still finalise it", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-04", "1:00", "Follow-up");
  const year = new Date().getFullYear();

  async function createDraft(day: string, invoiceDate: string) {
    await page.getByRole("link", { name: "Invoices", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
    await page.getByLabel("Client").selectOption({ label: "Acme" });
    await page.getByLabel("From").fill(day);
    await page.getByLabel("To").fill(day);
    await page.getByRole("button", { name: "Create draft" }).click();
    const form = page.getByRole("form", { name: "Dates and PDF" });
    await form.getByLabel("Invoice date").fill(invoiceDate);
    await form.getByRole("button", { name: "Save dates" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved");
  }

  await createDraft("2026-11-03", `${year}-12-31`);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await expect(page.getByText("has a later date than this one")).toHaveCount(0);
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();

  await createDraft("2026-11-04", `${year}-12-30`);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await expect(
    page.getByText(`Invoice ${year}-0001 of 31 Dec ${year} has a later date than this one. You can still finalise.`),
  ).toBeVisible();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0002 for Acme` })).toBeVisible();
});

test("a user cannot finalise a reverse charge draft until the client has a VAT number", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");

  await editClient(page, "Acme", (acme) => acme.getByLabel("Tax treatment").selectOption("reverse_charge"));

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const draftUrl = page.url();

  await expect(page.getByText("which by law carries the client's VAT number, and the client has none")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalise", exact: true })).toBeDisabled();

  await page.getByRole("link", { name: "the client" }).click();
  await expect(page).toHaveURL("/clients");
  await editClient(page, "Acme", (acme) => acme.getByLabel("VAT number (optional)").fill("NL987654321B01"));

  await page.goto(draftUrl);
  await expect(page.getByText("which by law carries the client's VAT number")).toHaveCount(0);
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: `Invoice ${new Date().getFullYear()}-0001 for Acme` })).toBeVisible();
});

test("a German workspace is warned about a missing seller contact and downloads an XRechnung", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  async function saveSettings(contact: Record<string, string>) {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await page.getByLabel("Company name").fill("Studio Huygens");
    await page.getByLabel("Street").fill("Torstrasse 1");
    await page.getByLabel("Postal code").fill("10119");
    await page.getByLabel("City").fill("Berlin");
    await page.getByLabel("Country").fill("DE");
    await page.getByLabel("VAT number").fill("DE123456789");
    await page.getByLabel("Default tax rate (%)").fill("19");
    await page.getByLabel("Tax name").fill("USt");
    for (const [label, value] of Object.entries(contact)) await page.getByLabel(label).fill(value);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
  }

  await saveSettings({});
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const draftUrl = page.url();
  const warning = page.getByRole("alert").filter({ hasText: "The XRechnung will miss your contact name, phone or e-mail" });
  await expect(warning).toBeVisible();

  await saveSettings({
    "Contact name for e-invoices": "Sam de Vries",
    "Contact phone for e-invoices": "+49 30 1234567",
    "Contact email for e-invoices": "billing@studio.example",
  });
  await page.goto(draftUrl);
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(warning).toHaveCount(0);

  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { name: `Invoice ${year}-0001 for Acme` })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download XML" })).toHaveCount(0);

  const downloadingXml = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download XRechnung" }).click();
  const xml = (await bytesOf(await downloadingXml)).toString("utf8");
  expect(xml).toContain("urn:xeinkauf.de:kosit:xrechnung_3.0");
  expect(xml).toContain("<cbc:ElectronicMail>billing@studio.example</cbc:ElectronicMail>");
});
