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
  await expect(workshop).toHaveCount(0);
  await expect(standup).toHaveCount(0);
});

test("a suggestion is changed before it is approved, and the hour has the changed project, times and note", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const workshop = page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" });
  await expect(workshop).toContainText("14:00 to 15:30");
  await expect(page.getByRole("button", { name: "Approve all with a project" })).toHaveCount(0);

  await workshop.getByRole("button", { name: "Change" }).click();
  await workshop.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await workshop.getByLabel("Start").fill("14:15");
  await workshop.getByLabel("End").fill("15:00");
  await workshop.getByLabel("Note").fill("Acme workshop and the roadmap");
  await workshop.getByRole("button", { name: "Approve" }).click();

  await expect(workshop).toHaveCount(0);
  const hour = page.getByRole("listitem").filter({ hasText: "From the calendar" });
  await expect(hour).toContainText("Website");
  await expect(hour).toContainText("Acme workshop and the roadmap");
  await expect(hour).toContainText("0:45");
});

test("a weekly approved on a project is suggested there again, and approve all takes only the suggestions that have a project", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const weeklies = page.getByRole("listitem", { name: "Suggested from your calendar: Weekly" });
  const approveAll = page.getByRole("button", { name: "Approve all with a project" });
  await expect(weeklies).toHaveCount(2);
  await expect(approveAll).toHaveCount(0);

  const yesterday = weeklies.last();
  await yesterday.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await yesterday.getByRole("button", { name: "Approve" }).click();

  await expect(weeklies).toHaveCount(1);
  await expect(weeklies.getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  await expect(approveAll).toHaveCount(1);

  await approveAll.click();

  await expect(weeklies).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "From the calendar" }).filter({ hasText: "Weekly" })).toHaveCount(2);
  await expect(page.getByRole("listitem", { name: "Suggested from your calendar: Standup" })).toBeVisible();
  await expect(page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" })).toBeVisible();
  await expect(approveAll).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("listitem", { name: /^Suggested from your calendar/ })).toHaveCount(2);
});
