import { activityMoment, ActivityUnavailable, type ActivityMoment } from "@huygen/domain";
import { fakeGitHub, fakeGitHubKeys, fakeLinear, fakeLinearKeys, gitHubProfile, linearProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeActivityConnections } from "../src/activity-configuration";
import { createApi } from "../src/index";
import { api, sharedDatabaseOptions, signUp } from "./api";

const baseUrl = "http://localhost";
const path = "/v1/profile/activity-connections";
const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const withGitHub = createApi({
  ...sharedDatabaseOptions,
  baseUrl,
  github: fakeGitHubKeys,
  gitHubAppSlug: "huygen-example",
  listGitHubInstallations: async () => [{ account: "acme", repositories: "selected" }],
});
const installUrl = "https://github.com/apps/huygen-example/installations/new";

type Redirect = Parameters<ReturnType<typeof fakeGitHub>["approve"]>[1];

interface Suggestions {
  suggestions: { id: string; kind: string; date: string; moments: { source: string }[] }[];
  unavailableSources: string[];
}

let github: ReturnType<typeof fakeGitHub>;
beforeEach(() => {
  github = fakeGitHub();
});
afterEach(() => github.restore());

function ask(on: typeof api, method: string, at: string, cookie: string) {
  return on.request(at, { method, headers: { cookie } });
}

async function connectionsOf(cookie: string, on = withGitHub) {
  const response = await ask(on, "GET", path, cookie);
  expect(response.status).toBe(200);
  return response.json();
}

describe(path, () => {
  it("connects GitHub, shows where the app is installed and disconnects", async () => {
    const { cookie } = await signUp();
    const notConnected = { connections: [{ provider: "github", status: "not_connected", installations: null, installUrl }] };
    expect(await connectionsOf(cookie)).toEqual(notConnected);

    const started = await ask(withGitHub, "POST", `${path}/github`, cookie);
    expect(started.status).toBe(200);
    const { redirectTo } = (await started.json()) as { redirectTo: string };
    const redirect = { redirectTo, sessionCookies: [...cookie.split("; "), ...started.headers.getSetCookie()] };
    const { location } = await github.approve((request) => withGitHub.request(request), redirect, gitHubProfile());

    expect(location).toBe("/profile");
    expect(await connectionsOf(cookie)).toEqual({
      connections: [{ provider: "github", status: "connected", installations: [{ account: "acme", repositories: "selected" }], installUrl }],
    });
    expect((await ask(withGitHub, "DELETE", `${path}/github`, cookie)).status).toBe(204);
    expect(await connectionsOf(cookie)).toEqual(notConnected);
  });

  it("suggests hours from the moments read with the token of the connection", async () => {
    const { cookie } = await signUp();
    const readRanges: { from: Date; to: Date }[] = [];
    const reading = createApi({
      ...sharedDatabaseOptions,
      baseUrl,
      github: fakeGitHubKeys,
      gitHubAppSlug: "huygen-example",
      readGitHubActivity: async (_accessToken, range) => {
        readRanges.push(range);
        return [activityMoment({ at: "2026-12-18T08:32:00Z" }), activityMoment({ at: "2026-12-18T08:58:00Z" })];
      },
    });
    const suggestions = "/v1/activity-suggestions?date=2026-12-18&timeZone=Europe%2FAmsterdam";
    expect((await ask(reading, "GET", suggestions, cookie)).status).toBe(409);

    const started = await ask(reading, "POST", `${path}/github`, cookie);
    const { redirectTo } = (await started.json()) as { redirectTo: string };
    await github.approve((request) => reading.request(request), { redirectTo, sessionCookies: [...cookie.split("; "), ...started.headers.getSetCookie()] }, gitHubProfile());

    const listed = await ask(reading, "GET", suggestions, cookie);
    expect(await listed.json()).toMatchObject({ suggestions: [{ kind: "block", start: "09:15", end: "10:00" }], unavailableSources: [] });
    expect(readRanges).toEqual([{ from: new Date("2026-12-10T17:00:00Z"), to: new Date("2026-12-19T05:00:00Z") }]);
  });

  it("connects Linear next to GitHub, joins the moments of both on one project and names Linear once it cannot be reached", async () => {
    const { cookie } = await signUp();
    const linear = fakeLinear();
    const places: ActivityMoment["places"] = [{ kind: "linear_team", id: "team-1", name: "Engineering" }];
    const atGitHub = ["2026-12-17T08:32:00Z", "2026-12-17T08:58:00Z", "2026-12-18T08:32:00Z"].map((at) => activityMoment({ at }));
    const atLinear = ["2026-12-16T08:32:00Z", "2026-12-16T08:58:00Z", "2026-12-18T08:58:00Z"].map((at) =>
      activityMoment({ at, source: "linear", kind: "status_change", places }),
    );
    try {
      const options = {
        ...sharedDatabaseOptions,
        baseUrl,
        github: fakeGitHubKeys,
        gitHubAppSlug: "huygen-example",
        linear: fakeLinearKeys,
        listGitHubInstallations: async () => [],
        readGitHubActivity: async () => atGitHub,
        readLinearActivity: async () => atLinear,
      };
      const on = createApi(options);
      const whileLinearIsDown = createApi({ ...options, readLinearActivity: () => Promise.reject(new ActivityUnavailable()) });
      for (const [provider, approve] of [
        ["github", (redirect: Redirect) => github.approve((request) => on.request(request), redirect, gitHubProfile())],
        ["linear", (redirect: Redirect) => linear.approve((request) => on.request(request), redirect, linearProfile())],
      ] as const) {
        const started = await ask(on, "POST", `${path}/${provider}`, cookie);
        const { redirectTo } = (await started.json()) as { redirectTo: string };
        expect((await approve({ redirectTo, sessionCookies: [...cookie.split("; "), ...started.headers.getSetCookie()] })).location).toBe("/profile");
      }
      expect(await connectionsOf(cookie, on)).toMatchObject({ connections: [{ provider: "github", status: "connected" }, { provider: "linear", status: "connected" }] });

      const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
      const send = (at: string, body: object) =>
        on.request(at, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
      const suggestions = async (from = on) => (await ask(from, "GET", `/v1/activity-suggestions?${new URLSearchParams(day)}`, cookie)).json() as Promise<Suggestions>;
      const client = (await (await send("/v1/clients", acme)).json()) as { id: string };
      const project = (await (await send("/v1/projects", { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" } })).json()) as { id: string };
      const { suggestions: before } = await suggestions();
      expect(before.map(({ kind, date }) => [kind, date])).toEqual([
        ["block", "2026-12-16"],
        ["block", "2026-12-17"],
        ["moment_question", "2026-12-18"],
        ["moment_question", "2026-12-18"],
      ]);
      for (const { id } of before.slice(0, 2)) {
        expect(await (await send(`/v1/activity-suggestions/${id}/approve`, { ...day, projectId: project.id })).json()).toMatchObject({ source: "activity" });
      }

      const together = await suggestions();
      expect(together).toMatchObject({ suggestions: [{ kind: "block", start: "09:15", end: "10:00", projectId: project.id }], unavailableSources: [] });
      expect(together.suggestions[0]!.moments.map(({ source }) => source)).toEqual(["github", "linear"]);

      expect(await suggestions(whileLinearIsDown)).toMatchObject({ suggestions: [{ kind: "moment_question", projectId: project.id }], unavailableSources: ["linear"] });
    } finally {
      linear.restore();
    }
  });

  it("offers nothing without the GitHub keys, and refuses to connect or disconnect", async () => {
    const { cookie } = await signUp();

    expect(await connectionsOf(cookie, api)).toEqual({ connections: [] });
    for (const method of ["POST", "DELETE"]) {
      const refused = await ask(api, method, `${path}/github`, cookie);
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual({ error: "Connecting GitHub for suggestions is not set up on this server." });
    }
  });

  it("asks a visitor to sign in", async () => {
    expect((await withGitHub.request(path)).status).toBe(401);
  });

  it("shows the fake activity source as connected", async () => {
    const { cookie } = await signUp();
    const faked = createApi({ ...sharedDatabaseOptions, activity: { momentsOf: async () => ({ moments: [], unavailableSources: [] }) }, activityConnections: fakeActivityConnections });

    expect(await connectionsOf(cookie, faked)).toEqual({ connections: fakeActivityConnections });
  });
});
