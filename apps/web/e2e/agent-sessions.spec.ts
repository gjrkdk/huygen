import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { joined, signUp } from "./steps";

async function addMachineThatReports(page: Page, request: APIRequestContext) {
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
        place: { kind: "repository", id: "acme/portal", name: "acme/portal" },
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

test("what happened at GitHub during a session shows under it once the suggestions have loaded, and the session does not wait for it", async ({ page, request }) => {
  await signUp(page);
  const report = await addMachineThatReports(page, request);
  await report("one", "prompt", 4);
  await report("one", "stop", 1);
  let loadSuggestions = () => {};
  const suggestionsMayLoad = new Promise<void>((resolve) => {
    loadSuggestions = resolve;
  });
  await page.route("**/v1/activity-suggestions?*", async (route) => {
    const asked = new URL(route.request().url());
    const { days } = (await (await page.request.get(`/v1/agent-sessions${asked.search}`)).json()) as { days: { date: string; sessions: { id: string; startsAt: string; start: string }[] }[] };
    const { date, sessions } = days[0]!;
    const { id, startsAt, start } = sessions[0]!;
    const moment = { at: startsAt, time: start, kind: "comment", source: "github", agent: null, place: "acme/portal", title: "Login fails", url: "https://example.com/issue", madeWithAgent: false };
    await suggestionsMayLoad;
    await route.fulfill({ json: { suggestions: [], sessionMoments: [{ sessionId: id, date, moments: [moment] }], unavailableSources: [] } });
  });

  await page.goto("/time");
  const session = page.getByRole("region", { name: "Agent time" }).getByRole("listitem").filter({ hasText: "branch-one" });
  const atGitHub = session.getByRole("list", { name: "At GitHub while the agent worked" });
  await expect(session).toContainText("Claude Code on Laptop");
  await expect(atGitHub).toHaveCount(0);

  loadSuggestions();

  await expect(atGitHub.getByRole("listitem")).toHaveCount(1);
  await expect(atGitHub).toContainText(/\d\d:\d\dComment: Login fails/);
  await expect(atGitHub.getByRole("link", { name: "Login fails" })).toHaveAttribute("href", "https://example.com/issue");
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
