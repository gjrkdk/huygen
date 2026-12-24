import { randomUUID } from "node:crypto";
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

test("a calendar link that stopped working is named on the time page and on the profile, with what the user can do", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });
  const work = calendar.getByRole("listitem", { name: "Work" });
  await calendar.getByLabel("Link of the calendar").fill(`https://calendar.example/stops-working/${randomUUID()}`);
  await calendar.getByRole("button", { name: "Add calendar link" }).click();
  await expect(work).toBeVisible();
  await expect(work).not.toContainText("Stopped working");

  await page.goto("/time");
  const notice = page.getByRole("status").filter({ hasText: "This calendar link stopped working, so Huygen suggests no hours from it: Work." });
  await expect(notice).toBeVisible();
  await expect(page.getByText("needs connecting again")).toHaveCount(0);
  await expect(page.getByText("could not be read")).toHaveCount(0);

  await notice.getByRole("link", { name: "See what you can do on your profile." }).click();
  await expect(work).toContainText("Stopped working since");
  await expect(work).toContainText("Share the calendar again at your calendar service");
  await work.getByRole("button", { name: "Remove: Work" }).click();
  await expect(work).toHaveCount(0);
  await page.goto("/time");
  await expect(page.getByText("No time entries yet.")).toBeVisible();
  await expect(notice).toHaveCount(0);
});
