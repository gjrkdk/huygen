import { activityMoment, calendarEvent, fakeCalendar, keptActivity, type ActivityMoment } from "@huygen/domain";
import { fakeGitHub, fakeGitHubKeys, gitHubProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApi } from "../src/index";
import { sharedDatabaseOptions, signUp } from "./api";

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const dayBefore = { ...day, date: "2026-12-17" };
const wholeDay = { from: new Date("2026-12-18T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };

const moments = [
  "2026-12-17T08:32:00Z",
  "2026-12-17T08:58:00Z",
  "2026-12-17T14:00:00Z",
  "2026-12-17T14:30:00Z",
  "2026-12-18T08:32:00Z",
  "2026-12-18T08:58:00Z",
  "2026-12-18T12:00:00Z",
  "2026-12-18T12:30:00Z",
  "2026-12-18T19:00:00Z",
].map((at) => activityMoment({ at }));

interface Suggestion {
  id: string;
  kind: string;
  date: string;
}

let github: ReturnType<typeof fakeGitHub>;
beforeEach(() => {
  github = fakeGitHub();
});
afterEach(() => github.restore());

async function connectedUser() {
  const { cookie, session } = await signUp();
  const profile = gitHubProfile();
  const kept = keptActivity();
  const read = vi.fn(async () => moments);
  const api = createApi({
    ...sharedDatabaseOptions,
    baseUrl: "http://localhost",
    github: fakeGitHubKeys,
    gitHubAppSlug: "huygen-example",
    listGitHubInstallations: async () => [],
    readGitHubActivity: read,
    keptActivity: kept,
  });

  function send(method: string, path: string, body?: object) {
    return api.request(path, { method, headers: { cookie, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }

  async function connect() {
    const started = await send("POST", "/v1/profile/activity-connections/github");
    const { redirectTo } = (await started.json()) as { redirectTo: string };
    const { location } = await github.approve((request) => api.request(request), { redirectTo, sessionCookies: [...cookie.split("; "), ...started.headers.getSetCookie()] }, profile);
    expect(location).toBe("/profile");
  }

  async function suggestions() {
    const response = await send("GET", `/v1/activity-suggestions?${new URLSearchParams(day)}`);
    expect(response.status).toBe(200);
    return ((await response.json()) as { suggestions: Suggestion[] }).suggestions;
  }

  async function project() {
    const client = (await (await send("POST", "/v1/clients", acme)).json()) as { id: string };
    const added = await send("POST", "/v1/projects", { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" } });
    return ((await added.json()) as { id: string }).id;
  }

  async function isKept() {
    const again = vi.fn(async (): Promise<ActivityMoment[]> => []);
    await kept.keeping({ provider: "github", momentsOf: again }).momentsOf(session.user.id, wholeDay);
    return again.mock.calls.length === 0;
  }

  await connect();
  return { read, send, connect, suggestions, project, isKept, email: session.user.email };
}

describe("the moments kept for the actions after a list", () => {
  it("answer approving, answering a question, ignoring and loading the list again without asking the source", async () => {
    const { read, send, suggestions, project } = await connectedUser();
    const projectId = await project();
    const [first, second] = await suggestions();
    const question = (await suggestions()).find(({ kind }) => kind === "moment_question")!;

    expect((await send("POST", `/v1/activity-suggestions/${first!.id}/approve`, { ...day, projectId })).status).toBe(201);
    expect((await send("POST", `/v1/activity-suggestions/${second!.id}/ignore`, day)).status).toBe(204);
    expect((await send("POST", `/v1/activity-suggestions/${question.id}/approve`, { ...day, projectId, duration: "0:40" })).status).toBe(201);

    const blocksLeft = (await suggestions()).filter(({ kind }) => kind !== "gap_question");
    expect(blocksLeft.map(({ kind, date }) => `${kind} ${date}`)).toEqual(["block 2026-12-18", "block 2026-12-18"]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("answer approving all of the day and of a day before it, and never suggesting", async () => {
    const { read, send, suggestions, project } = await connectedUser();
    const projectId = await project();
    const [first] = await suggestions();
    await send("POST", `/v1/activity-suggestions/${first!.id}/approve`, { ...day, projectId });

    const approvedOf = async (on: typeof day) => ((await (await send("POST", "/v1/suggestions/approve-all", on)).json()) as { timeEntries: object[] }).timeEntries;
    expect(await approvedOf(dayBefore)).toHaveLength(1);
    expect(await approvedOf(day)).toHaveLength(2);

    const question = (await suggestions()).find(({ kind }) => kind === "moment_question")!;
    const never = await send("POST", `/v1/activity-suggestions/${question.id}/never-suggest`, { ...day, place: { kind: "repository", id: "acme/portal" } });
    expect(never.status).toBe(204);
    expect((await suggestions()).filter(({ kind }) => kind !== "gap_question")).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("are dropped on disconnecting before the provider has revoked the access", async () => {
    const { send, suggestions, isKept } = await connectedUser();
    await suggestions();
    let keptWhileRevoking: Promise<boolean> | undefined;
    const answered = globalThis.fetch;
    const spied = vi.spyOn(globalThis, "fetch").mockImplementation(async (...request) => {
      keptWhileRevoking ??= isKept();
      await keptWhileRevoking;
      return answered(...request);
    });

    await send("DELETE", "/v1/profile/activity-connections/github");
    spied.mockRestore();

    expect(await keptWhileRevoking).toBe(false);
  });

  it("are dropped on connecting again, so the next list is fetched fresh", async () => {
    const { read, connect, suggestions, isKept } = await connectedUser();
    await suggestions();
    expect(await isKept()).toBe(true);

    await connect();

    await suggestions();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("are dropped on disconnecting", async () => {
    const { send, suggestions, isKept } = await connectedUser();
    await suggestions();
    expect(await isKept()).toBe(true);

    expect((await send("DELETE", "/v1/profile/activity-connections/github")).status).toBe(204);

    expect((await send("GET", `/v1/activity-suggestions?${new URLSearchParams(day)}`)).status).toBe(409);
    expect(await isKept()).toBe(false);
  });

  it("approve nothing over an event that started long before the day", async () => {
    const calendar = fakeCalendar();
    const activity = { momentsOf: async () => ({ moments, unavailableSources: [] }) };
    const api = createApi({ ...sharedDatabaseOptions, calendar, activity });
    const { cookie, session } = await signUp();
    const post = (path: string, body: object) => api.request(path, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
    const client = (await (await post("/v1/clients", acme)).json()) as { id: string };
    const project = (await (await post("/v1/projects", { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" } })).json()) as { id: string };
    calendar.connect(session.user.id, []);
    const listed = (await (await api.request(`/v1/activity-suggestions?${new URLSearchParams(day)}`, { headers: { cookie } })).json()) as { suggestions: Suggestion[] };
    await post(`/v1/activity-suggestions/${listed.suggestions[0]!.id}/approve`, { ...day, projectId: project.id });
    calendar.connect(session.user.id, [calendarEvent({ title: "Migration", startsAt: "2026-12-17T16:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);

    const approved = (await (await post("/v1/suggestions/approve-all", day)).json()) as { timeEntries: { startsAt: string }[] };

    expect(approved.timeEntries.map(({ startsAt }) => startsAt)).toEqual(["2026-12-18T11:45:00.000Z"]);
  });

  it("are dropped on deleting the account", async () => {
    const { send, suggestions, isKept, email } = await connectedUser();
    await suggestions();
    expect(await isKept()).toBe(true);

    expect((await send("DELETE", "/v1/account", { email })).status).toBe(204);

    expect(await isKept()).toBe(false);
  });
});
