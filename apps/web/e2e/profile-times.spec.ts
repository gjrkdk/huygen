import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./steps";

const farFromTheServer = "Pacific/Kiritimati";

test.use({ timezoneId: farFromTheServer });

function inTheBrowsersZone(moment: string) {
  return new Date(moment).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: farFromTheServer });
}

async function onlyOne(page: Page, path: string, list: string) {
  const answer = await page.request.get(path);
  return (await answer.json())[list][0] as Record<string, string>;
}

test("the times of a calendar link are in the browser's time zone, right after adding it and after a reload", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const calendar = page.getByRole("region", { name: "Calendar" });
  await calendar.getByLabel("Link of the calendar").fill(`https://calendar.example/stops-working/${randomUUID()}`);
  await calendar.getByRole("button", { name: "Add calendar link" }).click();
  const work = calendar.getByRole("listitem", { name: "Work" });
  await expect(work).toBeVisible();
  const { addedAt } = await onlyOne(page, "/v1/profile/calendar-links", "links");
  const added = `Added ${inTheBrowsersZone(addedAt!)}`;

  await expect(work).toContainText(added);
  await page.reload();
  await expect(work).toContainText(added);

  await page.goto("/time");
  await expect(page.getByText("This calendar link stopped working")).toBeVisible();
  const { stoppedWorkingAt } = await onlyOne(page, "/v1/profile/calendar-links", "links");
  await page.goto("/profile");
  await expect(work).toContainText(added);
  await expect(work).toContainText(`Stopped working since ${inTheBrowsersZone(stoppedWorkingAt!)}`);
});

test("the times of a machine are in the browser's time zone, right after each change and after a reload", async ({ page }) => {
  await signUp(page);
  await page.goto("/profile");
  const machines = page.getByRole("region", { name: "Machines" });
  await machines.getByLabel("Name of the machine").fill("Laptop");
  await machines.getByRole("button", { name: "Add machine" }).click();
  const token = await machines.getByRole("status").locator("code").innerText();
  const laptop = machines.getByRole("listitem", { name: "Laptop" });
  const { addedAt } = await onlyOne(page, "/v1/profile/machines", "machines");
  const added = `Added ${inTheBrowsersZone(addedAt!)}`;
  await expect(laptop).toContainText(added);

  const reported = await page.request.post("/v1/agent-events", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      agent: "Claude Code",
      sessionId: "session-1",
      kind: "prompt",
      at: new Date().toISOString(),
      place: { kind: "repository", id: "acme/portal", name: "acme/portal" },
      branch: "main",
    },
  });
  expect(reported.status()).toBe(204);
  await page.reload();
  const { lastReportedAt } = await onlyOne(page, "/v1/profile/machines", "machines");
  const lastReported = `Last reported ${inTheBrowsersZone(lastReportedAt!)}`;
  await expect(laptop).toContainText(added);
  await expect(laptop).toContainText(lastReported);

  await laptop.getByRole("button", { name: "Revoke: Laptop" }).click();
  await laptop.getByRole("button", { name: "Revoke for good" }).click();
  await expect(laptop.getByText(/^Revoked/)).toBeVisible();
  const { revokedAt } = await onlyOne(page, "/v1/profile/machines", "machines");
  const revoked = `Revoked ${inTheBrowsersZone(revokedAt!)}`;
  await expect(laptop).toContainText(revoked);
  await page.reload();
  for (const time of [added, lastReported, revoked]) await expect(laptop).toContainText(time);
});
