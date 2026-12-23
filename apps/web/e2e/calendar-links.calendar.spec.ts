import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signUp, signUpWithProject } from "./steps";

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

test("the events of a calendar link are suggested hours on the time page until the link is removed", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const calls = page.getByRole("listitem", { name: "Suggested from your calendar Work: Client call" });
  const workshop = page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" });
  await page.goto("/time");
  await expect(workshop).toBeVisible();
  await expect(calls).toHaveCount(0);

  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });
  await calendar.getByLabel("Link of the calendar").fill("webcal://p01-caldav.icloud.com/published/2/secret-token-9xQz");
  await calendar.getByRole("button", { name: "Add calendar link" }).click();
  await expect(calendar.getByRole("listitem", { name: "Work" })).toBeVisible();

  await page.goto("/time");
  await expect(calls).toHaveCount(8);
  await expect(calls.first()).toContainText("16:00 to 17:00");
  await calls.first().getByLabel("Project").selectOption({ label: "Website · Acme" });
  await calls.first().getByRole("button", { name: "Approve" }).click();
  await expect(calls).toHaveCount(7);
  await expect(calls.first().getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  const hour = page.getByRole("listitem").filter({ hasText: "From the calendar" });
  await expect(hour).toContainText("Client call");
  await expect(hour).toContainText("1:00");

  await page.goto("/profile");
  await calendar.getByRole("button", { name: "Remove: Work" }).click();
  await expect(calendar.getByRole("listitem", { name: "Work" })).toHaveCount(0);
  await page.goto("/time");
  await expect(workshop).toBeVisible();
  await expect(calls).toHaveCount(0);
  await expect(hour).toContainText("Client call");
});
