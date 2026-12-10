import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { password, signUpWithProject } from "./steps";

function localDayName(moment: Date) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(moment)
    .replace(",", "");
}

test("a user starts a timer, sees it run after a reload and in another session, and stops it", async ({ page, browser }) => {
  const email = `${randomUUID()}@example.com`;
  await signUpWithProject(page, email);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();

  const startForm = page.getByRole("form", { name: "Start a timer" });
  await startForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await startForm.getByLabel("Note").fill("Kick-off");
  await startForm.getByRole("button", { name: "Start timer" }).click();

  const running = page.getByRole("status", { name: "Running timer" });
  await expect(running).toContainText("Website");
  await expect(running).toContainText("Kick-off");
  const elapsed = running.getByLabel("Elapsed time");
  await expect(elapsed).toHaveText(/^0:0\d:\d\d$/);
  const firstReading = await elapsed.textContent();
  await expect(elapsed).not.toHaveText(firstReading!);
  const today = page.getByRole("region", { name: localDayName(new Date()) });
  await expect(today.getByRole("listitem").filter({ hasText: "Kick-off" })).toContainText("Running");
  await expect(today.getByRole("listitem").filter({ hasText: "Kick-off" }).getByRole("button", { name: "Edit" })).toHaveCount(0);

  await page.reload();
  await expect(running).toContainText("Kick-off");

  const otherSession = await browser.newContext();
  const otherPage = await otherSession.newPage();
  await otherPage.goto("/sign-in");
  await otherPage.getByLabel("Email address").fill(email);
  await otherPage.getByLabel("Password").fill(password);
  await otherPage.getByRole("button", { name: "Sign in" }).click();
  await otherPage.getByRole("link", { name: "Time" }).click();
  await expect(otherPage.getByRole("status", { name: "Running timer" })).toContainText("Kick-off");
  await otherSession.close();

  await running.getByRole("button", { name: "Stop timer" }).click();
  await expect(running).toHaveCount(0);
  await expect(today.getByRole("listitem").filter({ hasText: "Kick-off" })).toContainText("0:01");
  await expect(today.getByText("Total 0:01")).toBeVisible();
});

test("a user resumes an entry of today, changes its note while it runs, and its minutes add up", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const startForm = page.getByRole("form", { name: "Start a timer" });
  await startForm.getByLabel("Note").fill("Kick-off");
  await startForm.getByRole("button", { name: "Start timer" }).click();
  const running = page.getByRole("status", { name: "Running timer" });
  await running.getByRole("button", { name: "Stop timer" }).click();
  const today = page.getByRole("region", { name: localDayName(new Date()) });
  const entry = today.getByRole("listitem").filter({ hasText: "Kick-off" });
  await expect(entry).toContainText("0:01");

  await entry.getByRole("button", { name: "Resume" }).click();

  await expect(running.getByLabel("Elapsed time")).toHaveText(/^0:01:\d\d$/);
  await expect(entry).toContainText("Running on top of 0:01");
  await expect(today.getByText("Total 0:01")).toBeVisible();
  await expect(entry.getByRole("button", { name: "Resume" })).toHaveCount(0);

  await running.getByRole("button", { name: "Edit" }).click();
  const changeForm = page.getByRole("form", { name: "Change the running entry" });
  await expect(changeForm.getByLabel("Duration")).toHaveCount(0);
  await changeForm.getByLabel("Note").fill("Workshop");
  await changeForm.getByRole("button", { name: "Save" }).click();
  await expect(running).toContainText("Workshop");

  await running.getByRole("button", { name: "Stop timer" }).click();
  await expect(running).toHaveCount(0);
  await expect(today.getByRole("listitem")).toHaveCount(1);
  await expect(today.getByRole("listitem").filter({ hasText: "Workshop" })).toContainText("0:02");
});
