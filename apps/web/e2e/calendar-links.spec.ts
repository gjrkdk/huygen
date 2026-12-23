import { expect, test } from "@playwright/test";
import { signUp } from "./steps";

test("the profile has calendar links on a server without any provider set up", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });

  await expect(calendar.getByLabel("Link of the calendar")).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Add calendar link" })).toBeVisible();
  await expect(calendar).not.toContainText("the calendars you connect");
  await expect(calendar.getByRole("button", { name: /^Connect/ })).toHaveCount(0);
});
