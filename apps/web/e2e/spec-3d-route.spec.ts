import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { addTimeEntry, editClient, password } from "./steps";

async function pdfTextOf(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloading;
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await download.path())));
  return (await extractText(pdf, { mergePages: true })).text.replace(/\s+/g, " ");
}

test("a user's German client gets a German reverse charge invoice that stays German when the client becomes French, while a new draft is French", async ({ page }) => {
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByLabel("Company name").fill("Studio Huygens");
  await page.getByLabel("Street").fill("Prinsengracht 2");
  await page.getByLabel("Postal code").fill("1016 GA");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country").fill("NL");
  await page.getByLabel("VAT number").fill("NL123456789B01");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Friedrichstraße 1");
  await page.getByLabel("Postal code").fill("10117");
  await page.getByLabel("City").fill("Berlin");
  await page.getByLabel("Country (ISO code)").fill("DE");
  await page.getByLabel("VAT number (optional)").fill("DE123456789");
  await page.getByRole("button", { name: "Add client" }).click();
  const acme = page.getByRole("listitem").filter({ hasText: "Acme" });
  await expect(acme.getByText("Acme · Reverse charge")).toBeVisible();
  await editClient(page, "Acme", (client) => client.getByLabel("Invoice language").selectOption({ label: "German" }));
  await expect(acme).toContainText("German");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-10", "1:00", "Design review");

  async function createDraft(from: string, to: string) {
    await page.getByRole("link", { name: "Invoices", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
    const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
    await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
    await draftForm.getByLabel("From").fill(from);
    await draftForm.getByLabel("To").fill(to);
    await draftForm.getByRole("button", { name: "Create draft" }).click();
  }

  await createDraft("2026-11-01", "2026-11-30");
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByText("Language: German")).toBeVisible();
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();
  const finalisedUrl = page.url();

  const german = await pdfTextOf(page);
  expect(german).not.toMatch(/[\u2013\u2014]/);
  for (const expected of [
    "RECHNUNG",
    "Rechnungsempfänger",
    "Deutschland",
    "Rechnungsnummer 2026-0001",
    "Rechnungsdatum 9. Dez. 2026",
    "Fälligkeitsdatum 8. Jan. 2027",
    "Zeitraum 1. Nov. 2026 bis 30. Nov. 2026",
    "Beschreibung Menge Preis USt. Betrag",
    "Website 2:30 Std. 95,50 € 0% 238,75 €",
    "Zwischensumme 238,75 €",
    "Steuerschuldnerschaft des Leistungsempfängers 0,00 €",
    "Gesamt 238,75 €",
    "Bitte zahlen Sie innerhalb von 30 Tagen, bis zum 8. Jan. 2027",
    "Zeitaufstellung",
    "3. Nov. 2026 Kick-off 1:30",
  ]) {
    expect(german).toContain(expected);
  }

  await editClient(page, "Acme", (client) => client.getByLabel("Invoice language").selectOption({ label: "French" }));
  await expect(acme).toContainText("French");

  await page.goto(finalisedUrl);
  await expect(page.getByRole("heading", { name: "Invoice 2026-0001 for Acme" })).toBeVisible();
  const stillGerman = await pdfTextOf(page);
  expect(stillGerman).toContain("RECHNUNG");
  expect(stillGerman).toContain("Steuerschuldnerschaft des Leistungsempfängers");
  expect(stillGerman).not.toContain("FACTURE");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-12-01", "1:00", "Follow-up");
  await createDraft("2026-12-01", "2026-12-31");
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByText("Language: French")).toBeVisible();
  const french = await pdfTextOf(page);
  for (const expected of [
    "BROUILLON",
    "Facturé à",
    "Allemagne",
    "Date de facture 9 déc. 2026",
    "Période 1 déc. 2026 au 31 déc. 2026",
    "Quantité Prix TVA Montant",
    "Website 1:00 h 95,50 € 0% 95,50 €",
    "Autoliquidation 0,00 €",
    "Total 95,50 €",
    "Merci de payer dans un délai de 30 jours, avant le 8 janv. 2027",
  ]) {
    expect(french).toContain(expected);
  }
  expect(french).not.toContain("Steuerschuldnerschaft");
});
