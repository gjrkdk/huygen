import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { joined, signUp, signUpWithProject } from "./steps";

const portal = { kind: "repository", id: "acme/portal", name: "acme/portal" };

async function addMachineThatReports(page: Page, request: APIRequestContext, place = portal) {
  await page.goto("/profile");
  const machines = page.getByRole("region", { name: "Machines" });
  await machines.getByLabel("Name of the machine").fill("Laptop");
  await machines.getByRole("button", { name: "Add machine" }).click();
  const token = await machines.getByRole("status").locator("code").innerText();
  const now = Date.now();
  return async (sessionId: string, kind: "prompt" | "stop", minutesAgo: number) => {
    const response = await request.post("/v1/agent-events", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        agent: "Claude Code",
        sessionId,
        kind,
        at: new Date(now - minutesAgo * 60_000).toISOString(),
        place,
        branch: `branch-${sessionId}`,
      },
    });
    expect(response.status()).toBe(204);
  };
}

test("a user sees the session a machine reported on the time page, with the total of the day, and deletes it", async ({ page, request }) => {
  await signUp(page);
  const report = await addMachineThatReports(page, request);
  await report("one", "prompt", 4);
  await report("one", "stop", 1);

  await page.goto("/time");
  const agentTime = page.getByRole("region", { name: "Agent time" });
  const session = agentTime.getByRole("listitem").filter({ hasText: "branch-one" });
  await expect(session).toContainText("acme/portal");
  await expect(session).toContainText("Claude Code on Laptop");
  await expect(session).toContainText(/\d\d:\d\d to \d\d:\d\d, 1 prompt/);
  await expect(session).toContainText("0:03");
  await expect(session).not.toContainText("Ended without a stop");
  await expect(agentTime).toContainText("Total 0:03");
  await expect(agentTime).not.toContainText("side by side");

  await report("two", "prompt", 3);
  await page.reload();
  const other = agentTime.getByRole("listitem").filter({ hasText: "branch-two" });
  await expect(other).toContainText("Ended without a stop");
  await report("two", "stop", 1);
  await page.reload();
  await expect(agentTime).toContainText("Total 0:05");
  await expect(agentTime).toContainText("Sessions ran side by side. Each counts in full.");

  await session.getByRole("button", { name: "Delete" }).click();
  await session.getByRole("button", { name: "Yes, delete session" }).click();
  await expect(session).toHaveCount(0);
  await expect(agentTime).toContainText("Total 0:02");
});

test("a user chooses the project of a folder from a session, and leaves its sessions out until the profile undoes it", async ({ page, request }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const report = await addMachineThatReports(page, request, { kind: "folder", id: "notes", name: "notes" });
  await report("one", "prompt", 4);
  await report("one", "stop", 3);
  await report("two", "prompt", 2);
  await report("two", "stop", 1);

  await page.goto("/time");
  const agentTime = page.getByRole("region", { name: "Agent time" });
  const session = agentTime.getByRole("listitem").filter({ hasText: "branch-one" });
  const other = agentTime.getByRole("listitem").filter({ hasText: "branch-two" });
  await expect(session).toContainText("notes (Folder): No project chosen");
  await session.getByRole("button", { name: "Choose project: notes" }).click();
  await session.getByRole("combobox", { name: "Project" }).selectOption({ label: "Website · Acme" });
  await session.getByRole("button", { name: "Save project" }).click();

  await expect(session).toContainText("notes (Folder): Website · Acme");
  await expect(other).toContainText("notes (Folder): Website · Acme");
  await expect(session.getByRole("button", { name: "Change project: notes" })).toBeVisible();

  await other.getByRole("button", { name: "Never suggest from notes (Folder)" }).click();
  await expect(agentTime).toHaveCount(0);

  await page.goto("/profile");
  const places = page.getByRole("region", { name: "Never suggested" });
  await expect(places).toContainText("Folder");
  await places.getByRole("button", { name: "Suggest again: notes" }).click();
  await expect(places).toHaveCount(0);
  await page.goto("/time");
  await expect(session).toContainText("notes (Folder): No project chosen");
});

test("the owner does not see their own agent time when the time page shows a member", async ({ page, request, browser }) => {
  await signUp(page);
  await joined(page, browser, "Grace Hopper", "member");
  const report = await addMachineThatReports(page, request);
  await report("one", "prompt", 4);
  await report("one", "stop", 1);

  await page.goto("/time");
  const agentTime = page.getByRole("region", { name: "Agent time" });
  await expect(agentTime).toContainText("branch-one");

  const filter = page.getByRole("form", { name: "Filter by person" });
  await filter.getByLabel("Person").selectOption({ label: "Grace Hopper" });
  await filter.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/person=/);
  await page.waitForLoadState("networkidle");
  await expect(agentTime).toHaveCount(0);

  await filter.getByLabel("Person").selectOption({ label: "Ada Lovelace" });
  await filter.getByRole("button", { name: "Show" }).click();
  await expect(agentTime).toContainText("branch-one");
});
