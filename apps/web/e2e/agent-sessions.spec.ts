import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { localDateOf } from "../lib/local-date";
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

test("the owner sees the agent time per project and member in the week view, apart from the hours", async ({ page, request, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const grace = await joined(page, browser, "Grace Hopper", "member");
  const weekOfTheWork = `/time/week?date=${localDateOf(new Date(Date.now() - 4 * 60_000))}`;
  const secret = { kind: "folder", id: "secret", name: "secret" };
  for (const [person, place] of [[page, portal], [grace, portal], [grace, secret]] as const) {
    const report = await addMachineThatReports(person, request, place);
    await report(place.id, "prompt", 4);
    await report(place.id, "stop", 1);
  }
  for (const person of [page, grace]) {
    await person.goto("/time");
    const session = person.getByRole("region", { name: "Agent time" }).getByRole("listitem").filter({ hasText: "branch-acme/portal" });
    await session.getByRole("button", { name: "Choose project: acme/portal" }).click();
    await session.getByRole("combobox", { name: "Project" }).selectOption({ label: "Website · Acme" });
    await session.getByRole("button", { name: "Save project" }).click();
    await expect(session).toContainText("acme/portal (Repository): Website · Acme");
  }

  await page.goto(weekOfTheWork);
  const agentTime = page.getByRole("table", { name: "Agent time" });
  await expect(agentTime.getByRole("row", { name: "Ada Lovelace: Website · Acme" })).toContainText("0:03");
  await expect(agentTime.getByRole("row", { name: "Grace Hopper: Website · Acme" })).toContainText("0:03");
  await expect(agentTime.getByRole("row", { name: "Total" })).toContainText("0:06");
  await expect(agentTime).not.toContainText("Without a project");
  await expect(page.getByText("No time in this week yet.")).toBeVisible();

  const filter = page.getByRole("form", { name: "Filter by person" });
  await filter.getByLabel("Person").selectOption({ label: "Grace Hopper" });
  await filter.getByRole("button", { name: "Show" }).click();
  await expect(agentTime.getByRole("row", { name: "Total" })).toContainText("0:03");
  await expect(agentTime).not.toContainText("Ada Lovelace");
  await expect(agentTime).not.toContainText("Without a project");

  await grace.goto(weekOfTheWork);
  const ownAgentTime = grace.getByRole("table", { name: "Agent time" });
  await expect(ownAgentTime.getByRole("row", { name: "Website · Acme" })).toContainText("0:03");
  await expect(ownAgentTime.getByRole("row", { name: "Without a project" })).toContainText("0:03");
  await expect(ownAgentTime.getByRole("row", { name: "Total" })).toContainText("0:06");
});

test("a user books the session it reported as their own hours, is told what it overlaps, and can book it again after deleting the hour", async ({ page, request }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const report = await addMachineThatReports(page, request);
  await report("one", "prompt", 4);
  await report("one", "stop", 1);
  await report("two", "prompt", 4);
  await report("two", "stop", 1);

  await page.goto("/time");
  const agentTime = page.getByRole("region", { name: "Agent time" });
  const session = agentTime.getByRole("listitem").filter({ hasText: "branch-one" });
  const other = agentTime.getByRole("listitem").filter({ hasText: "branch-two" });
  const form = page.getByRole("form", { name: "Book as my hours" });
  const hour = page.getByRole("listitem").filter({ hasText: "From an agent session" });

  await session.getByRole("button", { name: "Book as my hours" }).click();
  await expect(form.getByLabel("Start")).toHaveValue(/^\d\d:\d[05]$/);
  await expect(form.getByLabel("Project")).toHaveValue("");
  await expect(form).not.toContainText("Overlaps with");
  await form.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await form.getByLabel("Note").fill("Login screen");
  await form.getByRole("button", { name: "Save hour" }).click();

  await expect(session).toContainText(/Booked as my hours: 0:\d\d, Website · Acme, Login screen/);
  await expect(session.getByRole("button", { name: "Book as my hours" })).toHaveCount(0);
  await expect(session).toContainText("0:03");
  await expect(agentTime).toContainText("Total 0:06");
  await expect(hour).toContainText("Login screen");

  await other.getByRole("button", { name: "Book as my hours" }).click();
  await expect(form).toContainText(/Overlaps with an hour you already have.*\d\d:\d\d to \d\d:\d\d, Website · Acme, Login screen/);
  const hourOfProposal = Number((await form.getByLabel("Start").inputValue()).slice(0, 2));
  const farAway = String((hourOfProposal + 12) % 24).padStart(2, "0");
  await form.getByLabel("Start").fill(`${farAway}:10`);
  await form.getByLabel("End").fill(`${farAway}:20`);
  await expect(form).not.toContainText("Overlaps with");
  await form.getByRole("button", { name: "Cancel" }).click();

  await hour.getByRole("button", { name: "Delete" }).click();
  await hour.getByRole("button", { name: "Yes, delete entry" }).click();
  await expect(hour).toHaveCount(0);
  await expect(session.getByRole("button", { name: "Book as my hours" })).toBeVisible();
});
