import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signUpWithProject } from "./steps";

test("the time page shows calendar events as suggestions; one is approved into an hour and another ignored", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/profile");
  await expect(page.getByRole("region", { name: "Calendar" })).toContainText("Google calendar: Connected");

  await page.getByRole("link", { name: "Time" }).click();
  const workshop = page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" });
  const standup = page.getByRole("listitem", { name: "Suggested from your calendar: Standup" });
  await expect(workshop).toContainText("14:00 to 15:30");
  await expect(standup).toContainText("09:00 to 09:15");
  await expect(page.getByText("No time entries yet.")).toHaveCount(0);

  await workshop.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await workshop.getByRole("button", { name: "Approve" }).click();

  await expect(workshop).toHaveCount(0);
  const hour = page.getByRole("listitem").filter({ hasText: "From the calendar" });
  await expect(hour).toContainText("Acme workshop");
  await expect(hour).toContainText("1:30");

  await standup.getByRole("button", { name: "Ignore" }).click();

  await expect(standup).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "From the calendar" })).toContainText("Acme workshop");
  await expect(page.getByRole("listitem", { name: /^Suggested from your calendar/ })).toHaveCount(0);
});
