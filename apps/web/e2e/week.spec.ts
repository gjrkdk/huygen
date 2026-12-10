import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, signUpWithProject } from "./steps";

test("a user fills a cell of the week view, changes it, and opens a day whose cell is read only", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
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
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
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

test("a user fills a week with Tab without waiting, changes a cell straight away, and every edit is kept", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.goto("/time/week?date=2026-12-03");
  const addRow = page.getByRole("form", { name: "Add a row" });
  await addRow.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addRow.getByRole("button", { name: "Add row" }).click();

  const days = ["Monday 30 November 2026", "Tuesday 1 December 2026", "Wednesday 2 December 2026", "Thursday 3 December 2026", "Friday 4 December 2026"];
  const cell = (day: string) => page.getByRole("textbox", { name: `Website · Acme, ${day}` });
  await cell(days[0]!).click();
  for (const [index] of days.entries()) {
    await page.keyboard.type(`1:0${index}`);
    await page.keyboard.press("Tab");
  }
  await cell(days[0]!).fill("2:00");
  await cell(days[0]!).press("Enter");
  await cell(days[1]!).fill("3:00");
  await cell(days[1]!).press("Tab");

  const website = page.getByRole("row", { name: /^Website · Acme/ });
  await expect(website.getByRole("cell").last()).toHaveText("8:09");
  await page.reload();
  for (const [index, day] of days.entries()) {
    await expect(cell(day)).toHaveValue(["2:00", "3:00", "1:02", "1:03", "1:04"][index]!);
  }
  await expect(website.getByRole("cell").last()).toHaveText("8:09");
});

test.describe("in the Netherlands", () => {
  test.use({ timezoneId: "Europe/Amsterdam" });

  test("a user opens the week view of their local today, Monday, while it is still Sunday in UTC", async ({ page }) => {
    await page.clock.setFixedTime("2026-12-06T23:30:00Z");
    await signUpWithProject(page, `${randomUUID()}@example.com`);
    await page.getByRole("link", { name: "Time" }).click();
    await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Week view" }).click();

    await expect(page).toHaveURL("/time/week?date=2026-12-07");
    await expect(page.getByRole("heading", { name: "7 Dec 2026 to 13 Dec 2026" })).toBeVisible();
  });
});
