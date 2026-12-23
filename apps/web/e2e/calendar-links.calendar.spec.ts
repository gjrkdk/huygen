import { expect, test } from "@playwright/test";
import { signUp } from "./steps";

test("a user adds a calendar link on the profile, sees it listed without its address and removes it", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });
  const address = calendar.getByLabel("Link of the calendar");
  const add = calendar.getByRole("button", { name: "Add calendar link" });
  await expect(calendar).toContainText("Anyone who has the link can read that calendar.");

  await address.fill("my calendar");
  await add.click();
  await expect(calendar.getByRole("alert")).toHaveText("This is not a link. Paste the whole link of your calendar.");

  await address.fill("webcal://p01-caldav.icloud.com/published/2/secret-token-9xQz");
  await add.click();
  const work = calendar.getByRole("listitem", { name: "Work" });
  await expect(work).toContainText("p01-caldav.icloud.com, ends in 9xQz");
  await expect(work).toContainText("Added");
  await expect(address).toHaveValue("");
  await expect(calendar.getByRole("alert")).toHaveCount(0);

  await address.fill("https://p01-caldav.icloud.com/published/2/secret-token-9xQz");
  await add.click();
  await expect(calendar.getByRole("alert")).toHaveText("You added this link before.");

  await page.reload();
  await expect(work).toBeVisible();
  expect(await page.content()).not.toContain("secret-token");

  await work.getByRole("button", { name: "Remove: Work" }).click();
  await expect(work).toHaveCount(0);
  await page.reload();
  await expect(add).toBeVisible();
  await expect(work).toHaveCount(0);

  await expect(page.getByRole("region", { name: "Delete your account" })).toContainText("Your calendar links are deleted too.");
});
