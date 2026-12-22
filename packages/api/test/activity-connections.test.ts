import { fakeGitHub, fakeGitHubKeys, gitHubProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeActivityConnections } from "../src/activity-configuration";
import { createApi } from "../src/index";
import { api, sharedDatabaseOptions, signUp } from "./api";

const baseUrl = "http://localhost";
const path = "/v1/profile/activity-connections";
const withGitHub = createApi({
  ...sharedDatabaseOptions,
  baseUrl,
  github: fakeGitHubKeys,
  gitHubAppSlug: "huygen-example",
  listGitHubInstallations: async () => [{ account: "acme", repositories: "selected" }],
});
const installUrl = "https://github.com/apps/huygen-example/installations/new";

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
    const faked = createApi({ ...sharedDatabaseOptions, activity: { momentsOf: async () => [] }, activityConnections: fakeActivityConnections });

    expect(await connectionsOf(cookie, faked)).toEqual({ connections: fakeActivityConnections });
  });
});
