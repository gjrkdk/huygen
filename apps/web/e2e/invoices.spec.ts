import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { addTimeEntry, daysFromToday, shortDate } from "./steps";

async function signUpWithAProject(page: Page) {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
}

function isoDate(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

test("a user makes a draft invoice from uninvoiced time, sees it and can no longer change its entries", async ({
  page,
}) => {
  await signUpWithAProject(page);

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-10", "1:00", "Design review");
  await addTimeEntry(page, "2026-12-01", "0:30", "Standup");

  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await expect(page.getByText("No invoices yet.")).toBeVisible();
  const today = new Date();
  await expect(page.getByLabel("From")).toHaveValue(isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)));
  await expect(page.getByLabel("To")).toHaveValue(isoDate(new Date(today.getFullYear(), today.getMonth(), 0)));

  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();

  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByText("No invoice number yet")).toBeVisible();
  const line = page.getByRole("rowgroup", { name: "Website at €95.50" });
  await expect(line.getByRole("row").first().getByRole("cell")).toHaveText(["Website", "2:30 h", "€95.50", "21%", "€238.75"]);
  await expect(line.getByRole("row").filter({ hasText: "3 Nov 2026 · Kick-off" })).toContainText("1:30");
  await expect(line.getByRole("row").filter({ hasText: "10 Nov 2026 · Design review" })).toContainText("1:00");
  await expect(page.getByText("Standup")).toHaveCount(0);
  await expect(page.getByRole("definition")).toHaveText(["€238.75", "€50.14", "€288.89"]);
  await expect(page.getByRole("term")).toHaveText(["Subtotal", "VAT 21% over €238.75", "Total"]);

  await page.getByRole("link", { name: "← Invoices" }).click();
  const invoices = page.getByRole("list", { name: "Invoices" });
  await expect(invoices.getByRole("listitem")).toHaveCount(1);
  await expect(invoices.getByRole("listitem")).toContainText("Acme");
  await expect(invoices.getByRole("listitem")).toContainText("1 Nov 2026 to 30 Nov 2026");
  await expect(invoices.getByRole("listitem")).toContainText("€288.89");

  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("form", { name: "Create a draft invoice" }).getByRole("alert")).toHaveText("There is no uninvoiced time for this client in this period.");
  await expect(invoices.getByRole("listitem")).toHaveCount(1);

  await page.getByRole("link", { name: "Time", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const kickOff = page.getByRole("listitem").filter({ hasText: "Kick-off" });
  await expect(kickOff).toContainText("On an invoice; it can no longer be changed or deleted.");
  await expect(kickOff.getByRole("button")).toHaveCount(0);
  const standup = page.getByRole("listitem").filter({ hasText: "Standup" });
  await expect(standup.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(standup.getByRole("button", { name: "Delete" })).toBeVisible();
});

test("a user deletes a draft invoice after confirming, and its time entries are free again", async ({ page }) => {
  await signUpWithAProject(page);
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

  await page.getByRole("button", { name: "Delete draft" }).click();
  await page.getByRole("button", { name: "Keep draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();

  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page.getByText("Delete this draft? Its time entries are no longer on an invoice")).toBeVisible();
  await page.getByRole("button", { name: "Yes, delete draft" }).click();

  await expect(page).toHaveURL(/\/invoices$/);
  await expect(page.getByText("No invoices yet.")).toBeVisible();
  await page.getByRole("link", { name: "Time", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const kickOff = page.getByRole("listitem").filter({ hasText: "Kick-off" });
  await expect(kickOff).not.toContainText("On an invoice");
  await expect(kickOff.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(kickOff.getByRole("button", { name: "Delete" })).toBeVisible();
});

test("a user changes, reorders and deletes the lines of a draft invoice", async ({ page }) => {
  await signUpWithAProject(page);
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("App");
  await page.getByLabel("Hourly rate (EUR)").fill("80");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "App · Acme" })).toBeVisible();
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "5:45", "Kick-off");
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "App · Acme" });
  await addForm.getByLabel("Date").fill("2026-11-04");
  await addForm.getByLabel("Duration").fill("1:00");
  await addForm.getByLabel("Note").fill("Release");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Release" })).toBeVisible();
  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();

  const website = page.getByRole("rowgroup", { name: "Website at €95.50" });
  await website.getByRole("button", { name: "Edit line" }).click();
  const form = page.getByRole("form", { name: "Change Website" });
  await expect(form.getByLabel("Hours")).toHaveValue("5:45");
  await form.getByLabel("Description").fill("Website redesign");
  await form.getByLabel("Hours").fill("5:20");
  await form.getByLabel("Rate (EUR)").fill("110");
  await form.getByLabel("Tax (%)").fill("9");
  await form.getByRole("button", { name: "Save line" }).click();

  const changed = page.getByRole("rowgroup", { name: "Website redesign at €110.00" });
  await expect(changed.getByRole("row").first().getByRole("cell")).toHaveText([
    "Website redesignedited, was 5:45 at €95.50",
    "5:20 h",
    "€110.00",
    "9%",
    "€586.67",
  ]);
  await expect(changed.getByRole("row").filter({ hasText: "3 Nov 2026 · Kick-off" })).toContainText("5:45");
  await expect(page.getByRole("term")).toHaveText(["Subtotal", "VAT 21% over €80.00", "VAT 9% over €586.67", "Total"]);
  await expect(page.getByRole("definition")).toHaveText(["€666.67", "€16.80", "€52.80", "€736.27"]);

  await expect(page.getByRole("rowgroup")).toHaveText([/^Description/, /^App/, /^Website redesign/]);
  await changed.getByRole("button", { name: "Move up" }).click();
  await expect(page.getByRole("rowgroup")).toHaveText([/^Description/, /^Website redesign/, /^App/]);

  const app = page.getByRole("rowgroup", { name: "App at €80.00" });
  await app.getByRole("button", { name: "Delete line" }).click();
  await app.getByRole("button", { name: "Yes, delete line" }).click();
  await expect(app).toHaveCount(0);
  await expect(changed.getByRole("button", { name: "Delete line" })).toHaveCount(0);
  await page.getByRole("link", { name: "Time", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Release" }).getByRole("button", { name: "Edit" })).toBeVisible();
});

test("a user takes a time entry off a draft invoice, which recalculates the line and frees the entry", async ({ page }) => {
  await signUpWithAProject(page);
  await page.getByRole("link", { name: "Time" }).click();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await addTimeEntry(page, "2026-11-10", "1:00", "Design review");
  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();

  const line = page.getByRole("rowgroup", { name: "Website at €95.50" });
  await line.getByRole("row").filter({ hasText: "Design review" }).getByRole("button", { name: "Take off" }).click();

  await expect(line.getByRole("row").filter({ hasText: "Design review" })).toHaveCount(0);
  await expect(line.getByRole("row").first().getByRole("cell")).toHaveText(["Website", "1:30 h", "€95.50", "21%", "€143.25"]);
  await expect(page.getByRole("definition")).toHaveText(["€143.25", "€30.08", "€173.33"]);
  await page.getByRole("link", { name: "Time", exact: true }).click();
  const designReview = page.getByRole("listitem").filter({ hasText: "Design review" });
  await expect(designReview).not.toContainText("On an invoice");
  await expect(designReview.getByRole("button", { name: "Edit" })).toBeVisible();
});

test("a user adds a discount line to a draft invoice and changes it", async ({ page }) => {
  await signUpWithAProject(page);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "2:00", "Kick-off");
  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();

  const addLine = page.getByRole("form", { name: "Add a line" });
  await addLine.getByLabel("Description").fill("Discount");
  await addLine.getByLabel("Quantity").fill("1");
  await addLine.getByLabel("Unit price (EUR)").fill("-20");
  await addLine.getByRole("button", { name: "Add line" }).click();

  const discount = page.getByRole("rowgroup", { name: "Discount at -€20.00" });
  await expect(discount.getByRole("row").first().getByRole("cell")).toHaveText(["Discount", "1", "-€20.00", "21%", "-€20.00"]);
  await expect(page.getByRole("definition")).toHaveText(["€171.00", "€35.91", "€206.91"]);

  await discount.getByRole("button", { name: "Edit line" }).click();
  const form = page.getByRole("form", { name: "Change Discount" });
  await form.getByLabel("Quantity").fill("1.5");
  await form.getByRole("button", { name: "Save line" }).click();
  const changed = page.getByRole("rowgroup", { name: "Discount at -€20.00" });
  await expect(changed.getByRole("row").first().getByRole("cell")).toHaveText(["Discount", "1.5", "-€20.00", "21%", "-€30.00"]);
  await expect(page.getByRole("definition")).toHaveText(["€161.00", "€33.81", "€194.81"]);
});

test("a user sets the dates of a draft and leaves the time specification out of its PDF", async ({ page }) => {
  await signUpWithAProject(page);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  await addTimeEntry(page, "2026-11-03", "1:30", "Kick-off");
  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();

  const today = daysFromToday(0);
  const inThirtyDays = daysFromToday(30);
  const form = page.getByRole("form", { name: "Dates and PDF" });
  await expect(form).toContainText(`Invoice date ${shortDate(today)}, due date ${shortDate(inThirtyDays)}`);
  await expect(form.getByText("Leave it empty for 30 days after the invoice date, the payment term.")).toBeVisible();
  await expect(form.getByLabel("Include the time specification in the PDF")).toBeChecked();
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", new RegExp(`pdf\\?today=${isoDate(today)}$`));

  await form.getByLabel("Invoice date").fill("2026-12-01");
  await form.getByLabel("Include the time specification in the PDF").uncheck();
  await form.getByRole("button", { name: "Save dates" }).click();

  await expect(form.getByRole("status")).toHaveText("Saved");
  await expect(form).toContainText("Invoice date 1 Dec 2026, due date 31 Dec 2026");
  await page.reload();
  await expect(form.getByLabel("Invoice date")).toHaveValue("2026-12-01");
  await expect(form.getByLabel("Include the time specification in the PDF")).not.toBeChecked();

  await form.getByLabel("Invoice date").fill("");
  await form.getByLabel("Due date").fill("2027-02-15");
  await form.getByRole("button", { name: "Save dates" }).click();
  await expect(form).toContainText(`Invoice date ${shortDate(today)}, due date 15 Feb 2027`);
});
