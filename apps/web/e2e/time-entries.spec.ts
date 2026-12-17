import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a user adds time entries, sees them per day, edits one, moves one and deletes one", async ({ page }) => {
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
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Intranet");
  await page.getByLabel("Hourly rate (EUR)").fill("120");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Intranet" })).toBeVisible();

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByText("No time entries yet.")).toBeVisible();

  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Date").fill("2026-12-03");
  await addForm.getByLabel("Duration").fill("0");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(addForm.getByLabel("Duration")).toHaveAccessibleDescription("A duration must be more than zero.");

  await addForm.getByLabel("Duration").fill("1:30");
  await addForm.getByLabel("Note").fill("Kick-off");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  const thirdOfDecember = page.getByRole("region", { name: "Thursday 3 December 2026" });
  await expect(thirdOfDecember.getByRole("listitem").filter({ hasText: "Kick-off" })).toContainText("1:30");

  await expect(addForm.getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  await expect(addForm.getByLabel("Date")).toHaveValue("2026-12-03");
  await expect(addForm.getByLabel("Duration")).toHaveValue("");
  await expect(addForm.getByLabel("Note")).toHaveValue("");
  await expect(addForm.getByLabel("Duration")).toBeFocused();

  await page.keyboard.type("1.5");
  await addForm.getByLabel("Note").fill("Design review");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(thirdOfDecember.getByText("Total 3:00")).toBeVisible();

  await addForm.getByLabel("Date").fill("2026-12-04");
  await addForm.getByLabel("Duration").fill("0:45");
  await addForm.getByLabel("Note").fill("Standup");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  const fourthOfDecember = page.getByRole("region", { name: "Friday 4 December 2026" });
  await expect(fourthOfDecember.getByText("Total 0:45")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).filter({ hasText: "December 2026" })).toHaveText([
    "Friday 4 December 2026",
    "Thursday 3 December 2026",
  ]);

  const kickOff = thirdOfDecember.getByRole("listitem").filter({ hasText: "Kick-off" });
  await kickOff.getByRole("button", { name: "Edit" }).click();
  await kickOff.getByLabel("Duration").fill("2:15");
  await kickOff.getByRole("button", { name: "Save" }).click();
  await expect(thirdOfDecember.getByText("Total 3:45")).toBeVisible();
  await expect(kickOff).toContainText("2:15");
  await expect(kickOff).toContainText("€95.50 per hour");

  await kickOff.getByRole("button", { name: "Edit" }).click();
  await expect(kickOff.getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  await kickOff.getByLabel("Project").selectOption({ label: "Intranet · Acme" });
  await kickOff.getByRole("button", { name: "Save" }).click();
  await expect(kickOff).toContainText("Intranet");
  await expect(kickOff).toContainText("€120.00 per hour");

  const designReview = thirdOfDecember.getByRole("listitem").filter({ hasText: "Design review" });
  let browserDialogs = 0;
  page.on("dialog", (dialog) => {
    browserDialogs += 1;
    return dialog.dismiss();
  });

  await designReview.getByRole("button", { name: "Delete" }).click();
  await expect(designReview.getByText("Delete this time entry?")).toBeVisible();
  await designReview.getByRole("button", { name: "Keep entry" }).click();
  await expect(designReview.getByText("Delete this time entry?")).toHaveCount(0);
  await expect(designReview).toContainText("1:30");
  await expect(thirdOfDecember.getByText("Total 3:45")).toBeVisible();

  await designReview.getByRole("button", { name: "Delete" }).click();
  await designReview.getByRole("button", { name: "Yes, delete entry" }).click();
  expect(browserDialogs).toBe(0);
  await expect(thirdOfDecember.getByText("Total 2:15")).toBeVisible();
  await expect(page.getByText("Design review")).toHaveCount(0);
});
