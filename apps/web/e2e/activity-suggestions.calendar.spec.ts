import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signUpWithProject } from "./steps";

test("the time page shows blocks of activity between hours and calendar suggestions; one is approved, one changed and approved, one ignored", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const blocks = page.getByRole("listitem", { name: /^Suggested from your activity/ });
  const suggestions = page.getByRole("listitem", { name: /^Suggested from your/ });
  await expect(blocks).toHaveCount(4);
  await expect(suggestions).toHaveCount(8);
  await expect(suggestions.filter({ hasText: /\d\d:\d\d to \d\d:\d\d/ })).toContainText([
    "09:00 to 09:15",
    "09:15 to 10:45",
    "11:00 to 12:00",
    "12:05 to 12:55",
    "14:00 to 15:30",
    "15:50 to 16:20",
    "11:00 to 12:00",
    "13:05 to 13:45",
  ]);

  const morning = blocks.filter({ hasText: "09:15 to 10:45" });
  const moments = morning.getByRole("list", { name: "What this rests on" }).getByRole("listitem");
  await expect(moments).toHaveCount(5);
  await expect(moments.nth(2)).toContainText("10:05");
  await expect(moments.nth(2)).toContainText("Commit: Cover the session with tests");
  await expect(moments.nth(2)).toContainText("GitHub, acme/portal, made with an agent");
  await expect(moments.nth(0)).not.toContainText("made with an agent");
  await expect(moments.nth(3).getByRole("link", { name: "Repair the login on Safari" })).toHaveAttribute("href", "https://example.com/activity");

  await morning.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await morning.getByRole("button", { name: "Approve" }).click();

  await expect(morning).toHaveCount(0);
  const hours = page.getByRole("listitem").filter({ hasText: "From activity" });
  await expect(hours).toHaveCount(1);
  await expect(hours).toContainText("Repair the login on Safari, Rename the settings");
  await expect(hours).toContainText("1:30");

  const noon = blocks.filter({ hasText: "12:05 to 12:55" });
  await noon.getByRole("button", { name: "Change" }).click();
  await noon.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await noon.getByLabel("Start").fill("12:00");
  await noon.getByLabel("End").fill("13:00");
  await noon.getByLabel("Note").fill("Discounts for Acme");
  await noon.getByRole("button", { name: "Approve" }).click();

  await expect(noon).toHaveCount(0);
  await expect(hours.filter({ hasText: "Discounts for Acme" })).toContainText("1:00");

  const afternoon = blocks.filter({ hasText: "15:50 to 16:20" });
  await afternoon.getByRole("button", { name: "Ignore" }).click();

  await expect(afternoon).toHaveCount(0);
  await page.reload();
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toContainText("13:05 to 13:45");
  await expect(hours).toHaveCount(2);
});

test("the time page says that activity suggestions are loading, while the hours and the calendar suggestions are there already", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/v1/activity-suggestions?*", async (route) => {
    await answered;
    await route.continue();
  });

  await page.goto("/time");
  const loading = page.getByRole("status").filter({ hasText: "Looking for hours to suggest from your activity" });
  await expect(loading).toBeVisible();
  await expect(page.getByRole("listitem", { name: /^Suggested from your calendar/ })).toHaveCount(4);
  await expect(page.getByRole("listitem", { name: /^Suggested from your activity/ })).toHaveCount(0);

  answer();

  await expect(page.getByRole("listitem", { name: /^Suggested from your activity/ })).toHaveCount(4);
  await expect(loading).toHaveCount(0);
});

test("ignoring an event gives its time back to the activity in it", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const morning = page.getByRole("listitem", { name: /^Suggested from your activity/ }).filter({ hasText: "09:15 to" });
  await expect(morning).toContainText("09:15 to 10:45");

  await page.getByRole("listitem", { name: "Suggested from your calendar: Weekly" }).first().getByRole("button", { name: "Ignore" }).click();

  await expect(morning).toContainText("09:15 to 11:20");
});

test("the profile shows GitHub and Linear as connected, where its app is installed and how to install it on another organization", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/profile");

  const activity = page.getByRole("region", { name: "Activity" });
  await expect(activity).toContainText("GitHub: Connected");
  await expect(activity).toContainText("Linear: Connected");
  await expect(activity.getByRole("button", { name: "Disconnect Linear" })).toBeVisible();
  await expect(activity.getByRole("listitem")).toHaveText(["ada-lovelace (all repositories)", "acme (selected repositories)"]);
  await expect(activity.getByRole("link", { name: "Add another account or organization" })).toHaveAttribute(
    "href",
    "https://github.com/apps/huygen/installations/new",
  );
  await expect(activity).toContainText("In an organization you do not own, an owner has to install the app.");
  expect(pageErrors).toEqual([]);
});

test("a repository goes to the project picked for its first block, and approve all takes the blocks that have a project", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const blocks = page.getByRole("listitem", { name: /^Suggested from your activity/ });
  const approveAll = page.getByRole("button", { name: "Approve all with a project" });
  const first = blocks.filter({ hasText: "13:05 to 13:45" });
  const next = blocks.filter({ hasText: "09:15 to 10:45" });
  await expect(next.getByLabel("Project").locator("option:checked")).toHaveText("Choose a project");
  await expect(approveAll).toHaveCount(0);

  await first.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await first.getByRole("button", { name: "Approve" }).click();

  await expect(first).toHaveCount(0);
  await expect(next.getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  await expect(approveAll).toHaveCount(1);

  await approveAll.click();

  await expect(page.getByRole("listitem").filter({ hasText: "From activity" })).toHaveCount(3);
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toContainText("Northwind shop");
  await expect(approveAll).toHaveCount(0);
  await expect(page.getByRole("listitem", { name: /^How long did this take/ })).toHaveCount(1);
});

test("a single moment is asked about without times, and an answer makes it an hour", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const question = page.getByRole("listitem", { name: "How long did this take?: Login fails on Firefox" });
  await expect(question).toHaveCount(1);
  await expect(question.getByRole("list", { name: "What this rests on" }).getByRole("listitem")).toContainText(["21:40"]);
  await expect(question).not.toContainText(/\d\d:\d\d to \d\d:\d\d/);

  await question.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await question.getByRole("button", { name: "Approve" }).click();
  await expect(question).toContainText("Give a duration, or a start and an end such as 09:00 and 10:30.");

  await question.getByLabel("Duration").fill("0:40");
  await question.getByRole("button", { name: "Approve" }).click();

  await expect(question).toHaveCount(0);
  const hour = page.getByRole("listitem").filter({ hasText: "From activity" });
  await expect(hour).toContainText("Login fails on Firefox");
  await expect(hour).toContainText("0:40");
  await page.reload();
  await expect(hour).toHaveCount(1);
  await expect(question).toHaveCount(0);
});

test("an empty stretch between work on one project is asked about, and one click makes it an hour", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const question = page.getByRole("listitem", { name: "Did you work on this in between?: Website · Acme" });
  const noon = page.getByRole("listitem", { name: /^Suggested from your activity/ }).filter({ hasText: "12:05 to 12:55" });
  await noon.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await noon.getByRole("button", { name: "Approve" }).click();
  await expect(noon).toHaveCount(0);
  await expect(question).toHaveCount(0);
  const workshop = page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" });
  await workshop.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await workshop.getByRole("button", { name: "Approve" }).click();

  await expect(question).toHaveCount(1);
  await expect(question).toContainText("12:55 to 14:00");
  await expect(question.getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
  await expect(question.getByRole("list", { name: "What this rests on" })).toHaveCount(0);

  await question.getByRole("button", { name: "Approve" }).click();

  await expect(question).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "1:05" })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "1:05" })).toHaveCount(1);
  await expect(question).toHaveCount(0);
});

test("a repository is never suggested again until the profile undoes it", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.goto("/time");
  const blocks = page.getByRole("listitem", { name: /^Suggested from your activity/ });
  await expect(blocks).toHaveCount(4);

  await blocks.first().getByRole("button", { name: "Never suggest from acme/portal" }).click();

  await expect(blocks).toHaveCount(1);
  await page.goto("/profile");
  const places = page.getByRole("region", { name: "Never suggested" });
  await expect(places).toContainText("acme/portal");
  await places.getByRole("button", { name: "Suggest again: acme/portal" }).click();

  await expect(places).toHaveCount(0);
  await page.goto("/time");
  await expect(blocks).toHaveCount(4);
});

test("the time page names a source that cannot be reached, and still shows the calendar suggestions", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.route("**/v1/activity-suggestions?*", (route) => route.fulfill({ json: { suggestions: [], unavailableSources: ["github", "linear"] } }));

  await page.goto("/time");

  await expect(page.getByRole("status").filter({ hasText: "Huygen could not read your activity at GitHub" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Huygen could not read your activity at Linear" })).toBeVisible();
  await expect(page.getByRole("listitem", { name: /^Suggested from your calendar/ })).toHaveCount(4);
});
