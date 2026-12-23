import { expect, test } from "@playwright/test";
import { signUp } from "./steps";

test("the profile has calendar links on a server without any provider set up", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });

  await expect(calendar.getByLabel("Link of the calendar")).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Add calendar link" })).toBeVisible();
  await expect(calendar.getByRole("link", { name: "How to get the link of your calendar" })).toHaveAttribute("href", /\/docs\/connect-a-calendar\.md$/);
  await expect(calendar).not.toContainText("the calendars you connect");
  await expect(calendar.getByRole("button", { name: /^Connect/ })).toHaveCount(0);
});

test("a calendar link alone gives suggested hours on the time page, without a connected calendar", async ({ page }) => {
  await signUp(page);
  const calls = page.getByRole("listitem", { name: "Suggested from your calendar Work: Client call" });
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });
  await calendar.getByLabel("Link of the calendar").fill("https://calendar.example/work.ics");
  await calendar.getByRole("button", { name: "Add calendar link" }).click();
  await expect(calendar.getByRole("listitem", { name: "Work" })).toBeVisible();

  await page.goto("/time");

  await expect(calls).toHaveCount(8);
});
