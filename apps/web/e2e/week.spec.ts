import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a user fills a cell of the week view, changes it, and opens a day whose cell is read only", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await page.getByRole("link", { name: "Week view" }).click();
  await expect(page).toHaveURL("/time/week");

  await page.goto("/time/week?date=2026-12-03");
  await expect(page.getByRole("heading", { name: "30 Nov 2026 to 6 Dec 2026" })).toBeVisible();
  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page.getByRole("heading", { name: "23 Nov 2026 to 29 Nov 2026" })).toBeVisible();
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page.getByRole("heading", { name: "30 Nov 2026 to 6 Dec 2026" })).toBeVisible();
  await expect(page.getByText("No time in this week yet.")).toBeVisible();

  const addRow = page.getByRole("form", { name: "Add a row" });
  await addRow.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addRow.getByRole("button", { name: "Add row" }).click();

  const thursday = page.getByRole("textbox", { name: "Website · Acme, Thursday 3 December 2026" });
  await thursday.fill("soon");
  await thursday.press("Enter");
  await expect(thursday).toHaveAccessibleDescription("Enter a duration such as 1:30 or 1.5.");

  await thursday.fill("1:30");
  await thursday.press("Enter");
  const website = page.getByRole("row", { name: /^Website · Acme/ });
  const totals = page.getByRole("row", { name: /^Total/ });
  await expect(website.getByRole("cell").last()).toHaveText("1:30");
  await expect(totals).toContainText("1:30");
  await expect(thursday).toHaveAccessibleDescription("");

  await thursday.fill("2.5");
  await thursday.press("Enter");
  await expect(website.getByRole("cell").last()).toHaveText("2:30");
  await expect(thursday).toHaveValue("2:30");

  await page.getByRole("link", { name: "Time" }).click();
  const thirdOfDecember = page.getByRole("region", { name: "Thursday 3 December 2026" });
  await expect(thirdOfDecember.getByText("Total 2:30")).toBeVisible();
  await addTimeEntry(page, "2026-12-03", "1:00", "Standup");

  await page.goto("/time/week?date=2026-12-03");
  const readOnly = page.getByRole("link", { name: "Website · Acme, Thursday 3 December 2026" });
  await expect(readOnly).toHaveText("3:30");
  await expect(thursday).toHaveCount(0);
  await readOnly.click();
  await expect(page).toHaveURL("/time#day-2026-12-03");
});
