import { randomUUID } from "node:crypto";
import { accounts, and, closeDatabase, createDatabase, eq } from "@huygen/db";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { fakeGitHub, fakeGitHubKeys, gitHubProfile, type ProviderProfile } from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { ActivityAccessRefused, ActivityUnavailable, NoActivitySourceConnected, type ReadActivity } from "../tracking/activity/activity-source";
import { ignoreActivitySuggestion, listActivitySuggestions } from "../tracking/activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "../tracking/activity/fake-activity-source";
import { ConnectionNotSetUp, type ActivityInstallation } from "./activity-connections";
import { createIdentity, Unauthenticated, type Actor } from "./identity";
import { OnlySignInMethod } from "./social-sign-in";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const identity = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, github: fakeGitHubKeys, gitHubAppSlug: "huygen-example" });
const installUrl = "https://github.com/apps/huygen-example/installations/new";
const acme: ActivityInstallation = { account: "acme", repositories: "selected" };
const installedOnAcme = async () => [acme];

let github: ReturnType<typeof fakeGitHub>;
beforeEach(() => {
  github = fakeGitHub();
});
afterEach(() => {
  github.restore();
  vi.restoreAllMocks();
});

async function signedUp() {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return { actor, sessionCookies, headers: sessionHeaders(sessionCookies) };
}

type User = Pick<Awaited<ReturnType<typeof signedUp>>, "sessionCookies" | "headers">;

async function signedUpWithGitHub(profile = gitHubProfile()): Promise<User> {
  const { sessionCookies } = await github.approve(identity.handleProviderCallback, await identity.startProviderSignUp("github", {}), profile);
  const live = sessionCookies.filter((cookie) => !cookie.includes("Max-Age=0"));
  return { sessionCookies: live, headers: sessionHeaders(live) };
}

async function connect({ headers, sessionCookies }: User, profile: ProviderProfile = gitHubProfile()) {
  const redirect = await identity.startConnectingActivity("github", headers);
  return github.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...sessionCookies, ...redirect.sessionCookies] }, profile);
}

async function connectionOf({ headers }: User, installations: (accessToken: string) => Promise<ActivityInstallation[]> = installedOnAcme) {
  const [connection] = await identity.activityConnections(headers, { github: installations });
  return connection!;
}

async function expireAccessTokenOf(userId: string) {
  await database
    .update(accounts)
    .set({ accessTokenExpiresAt: new Date(Date.now() - 60_000) })
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "github-activity")));
}

const connected = { provider: "github", status: "connected", installations: [acme], installUrl };
const disconnected = { provider: "github", status: "disconnected", installations: null, installUrl };
const notConnected = { provider: "github", status: "not_connected", installations: null, installUrl };

describe("connecting GitHub for suggestions", () => {
  it("leaves for the GitHub App of this server and comes back to an address of its own", async () => {
    const { headers } = await signedUp();

    const { redirectTo } = await identity.startConnectingActivity("github", headers);

    const authorization = new URL(redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorization.searchParams.get("client_id")).toBe(fakeGitHubKeys.clientId);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/github-activity`);
  });

  it("connects a GitHub account of another address, and shows where the app is installed", async () => {
    const user = await signedUp();
    expect(await connectionOf(user)).toEqual(notConnected);

    const { location } = await connect(user);

    expect(location).toBe("/profile");
    expect(await connectionOf(user)).toEqual(connected);
    expect(await identity.signInMethods(user.headers)).toEqual(["password"]);
  });

  it("is not done by signing in with GitHub", async () => {
    const user = await signedUpWithGitHub();

    expect(await connectionOf(user)).toEqual(notConnected);
  });

  it("refuses a GitHub account that is connected to another Huygen account", async () => {
    const profile = gitHubProfile();
    await connect(await signedUp(), profile);
    const second = await signedUp();

    const { location } = await connect(second, profile);

    const back = new URL(location, appUrl);
    expect(back.pathname).toBe("/profile");
    expect(back.searchParams.get("provider")).toBe("github-activity");
    expect(back.searchParams.get("error")).toBe("account_already_linked_to_different_user");
    expect(await connectionOf(second)).toEqual(notConnected);
  });

  it("replaces the GitHub account connected before, which another Huygen account can then connect", async () => {
    const user = await signedUp();
    const before = gitHubProfile();
    await connect(user, before);

    await connect(user);

    expect(github.grantsOf(before)).toEqual([{ revoked: true }]);
    expect(await connectionOf(user)).toEqual(connected);
    const other = await signedUp();
    await connect(other, before);
    expect(await connectionOf(other)).toEqual(connected);
  });
});

describe("the connection as a way to sign in", () => {
  it("does not count: unlinking the only way to sign in stays refused", async () => {
    const profile = gitHubProfile();
    const user = await signedUpWithGitHub(profile);
    await connect(user, profile);

    await expect(identity.unlinkProvider("github", user.headers)).rejects.toThrow(OnlySignInMethod);

    expect(await identity.signInMethods(user.headers)).toEqual(["github"]);
    expect(await connectionOf(user)).toEqual(connected);
  });

  it("does not sign in when the answer to a sign in is sent to the address of the connection", async () => {
    const profile = gitHubProfile();
    await connect(await signedUp(), profile);
    const redirect = await identity.startProviderSignIn("github", {});
    const toTheConnection = new URL(redirect.redirectTo);
    toTheConnection.searchParams.set("redirect_uri", `${appUrl}/api/auth/callback/github-activity`);

    const { location, sessionCookies } = await github.approve(identity.handleProviderCallback, { ...redirect, redirectTo: toTheConnection.href }, profile);

    expect(new URL(location, appUrl).searchParams.has("error")).toBe(true);
    expect(sessionCookies.some((cookie) => cookie.includes("session_token=") && !cookie.includes("Max-Age=0"))).toBe(false);
  });
});

describe("the tokens of the connection", () => {
  it("are refreshed on use, and the new refresh token is kept", async () => {
    const user = await signedUp();
    await connect(user);
    const tokens: string[] = [];
    const seeing = async (accessToken: string) => (tokens.push(accessToken), [acme]);

    for (let use = 0; use < 3; use += 1) {
      await expireAccessTokenOf(user.actor.userId);
      expect(await connectionOf(user, seeing)).toEqual(connected);
    }

    expect(tokens).toEqual(github.refreshed);
    expect(new Set(tokens).size).toBe(3);
  });

  it("are refreshed once when two requests use them at the same time", async () => {
    const user = await signedUp();
    await connect(user);
    await expireAccessTokenOf(user.actor.userId);

    const both = await Promise.all([connectionOf(user), connectionOf(user)]);

    expect(both).toEqual([connected, connected]);
    expect(github.refreshRequests).toHaveLength(1);
  });

  it("show the connection as disconnected once they no longer refresh, until it is connected again", async () => {
    const user = await signedUp();
    const profile = gitHubProfile();
    await connect(user, profile);
    github.revokeEverything();
    await expireAccessTokenOf(user.actor.userId);

    expect(await connectionOf(user)).toEqual(disconnected);

    await connect(user, profile);
    expect(await connectionOf(user)).toEqual(connected);
  });

  it("show the connection as disconnected once GitHub refuses them", async () => {
    const user = await signedUp();
    await connect(user);

    const connection = await connectionOf(user, async () => {
      throw new ActivityAccessRefused();
    });

    expect(connection).toEqual(disconnected);
  });

  it("stay when GitHub cannot be reached, for refreshing or for the installations", async () => {
    const user = await signedUp();
    await connect(user);
    const unreachable = async () => {
      throw new ActivityUnavailable();
    };

    expect(await connectionOf(user, unreachable)).toEqual({ ...connected, installations: null });
    github.takeRefreshesDown();
    await expireAccessTokenOf(user.actor.userId);
    expect(await connectionOf(user)).toEqual({ ...connected, installations: null });
  });
});

describe("reading activity through the connection", () => {
  const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
  const moments = [activityMoment({ at: "2026-12-18T08:32:00Z" }), activityMoment({ at: "2026-12-18T08:58:00Z" })];

  function suggestionsOf(actor: Actor, read: ReadActivity) {
    return listActivitySuggestions(database, actor, { activity: identity.activity({ github: read, linear: async () => [] })!, calendar: null }, day);
  }

  it("uses the token of the connection, and not the one of signing in", async () => {
    const user = await signedUp();
    await expect(suggestionsOf(user.actor, async () => moments)).rejects.toThrow(NoActivitySourceConnected);
    const profile = gitHubProfile();
    await connect(user, profile);
    const tokens: string[] = [];

    const { suggestions, unavailableSources } = await suggestionsOf(user.actor, async (accessToken) => {
      tokens.push(accessToken);
      return moments;
    });

    expect(suggestions).toHaveLength(1);
    expect(unavailableSources).toEqual([]);
    const [connection] = await database.select().from(accounts).where(and(eq(accounts.userId, user.actor.userId), eq(accounts.providerId, "github-activity")));
    expect(tokens).toEqual([connection!.accessToken]);
  });

  it("shows GitHub as disconnected once it refuses a refreshed token too", async () => {
    const user = await signedUp();
    await connect(user);
    const refused = () => Promise.reject(new ActivityAccessRefused());

    await expect(suggestionsOf(user.actor, refused)).rejects.toThrow(NoActivitySourceConnected);

    expect(await connectionOf(user)).toEqual(disconnected);
  });

  it("names GitHub when it cannot be reached, and keeps the connection", async () => {
    const user = await signedUp();
    await connect(user);
    const unreachable = () => Promise.reject(new ActivityUnavailable());

    expect(await suggestionsOf(user.actor, unreachable)).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["github"] });

    expect(await connectionOf(user)).toEqual(connected);
  });
});

describe("disconnecting GitHub", () => {
  it("revokes the token of the connection at GitHub, deletes it and leaves signing in alone", async () => {
    const profile = gitHubProfile();
    const user = await signedUpWithGitHub(profile);
    await connect(user, profile);

    await identity.disconnectActivity("github", user.headers);

    expect(github.grantsOf(profile)).toEqual([{ revoked: false }, { revoked: true }]);
    expect(await connectionOf(user)).toEqual(notConnected);
    expect(await identity.signInMethods(user.headers)).toEqual(["github"]);
  });

  it("revokes a connection whose access token expired", async () => {
    const user = await signedUp();
    const profile = gitHubProfile();
    await connect(user, profile);
    await expireAccessTokenOf(user.actor.userId);

    await identity.disconnectActivity("github", user.headers);

    expect(github.grantsOf(profile)).toEqual([{ revoked: true }]);
  });

  it("goes on when GitHub does not revoke the token, and logs it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await signedUp();
    await connect(user);
    github.takeRevocationsDown();

    await identity.disconnectActivity("github", user.headers);

    expect(github.revocationRequests).toHaveLength(1);
    expect(logged).toHaveBeenCalledWith("A grant could not be revoked at its provider:", expect.any(Error));
    expect(await connectionOf(user)).toEqual(notConnected);
  });

  it("disconnects a connection that already lost its access", async () => {
    const user = await signedUp();
    await connect(user);
    github.revokeEverything();
    await expireAccessTokenOf(user.actor.userId);
    expect(await connectionOf(user)).toEqual(disconnected);

    await identity.disconnectActivity("github", user.headers);

    expect(await connectionOf(user)).toEqual(notConnected);
  });

  it("keeps what the user decided", async () => {
    const user = await signedUp();
    await connect(user);
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const activity = fakeActivitySource();
    activity.connect(user.actor.userId, [activityMoment({ at: "2026-12-18T08:32:00Z" }), activityMoment({ at: "2026-12-18T08:58:00Z" })]);
    const sources = { activity, calendar: null };
    const { suggestions: [block] } = await listActivitySuggestions(database, user.actor, sources, day);
    await ignoreActivitySuggestion(database, user.actor, sources, { ...day, id: block!.id });

    await identity.disconnectActivity("github", user.headers);

    expect((await listActivitySuggestions(database, user.actor, sources, day)).suggestions).toEqual([]);
  });
});

describe("deleting the account", () => {
  it("revokes and deletes the tokens of the connection and of signing in", async () => {
    const profile = gitHubProfile();
    const user = await signedUpWithGitHub(profile);
    const { userId, email } = await identity.authenticate(user.headers);
    await connect(user, profile);
    await expireAccessTokenOf(userId);

    await identity.deleteAccount(user.headers, { email });

    expect(github.grantsOf(profile)).toEqual([{ revoked: true }, { revoked: true }]);
    expect(await database.select().from(accounts).where(eq(accounts.userId, userId))).toEqual([]);
  });

  it("goes on when GitHub cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await signedUp();
    await connect(user);
    github.takeRevocationsDown();

    await identity.deleteAccount(user.headers, { email: user.actor.email });

    await expect(identity.session(user.headers)).rejects.toThrow(Unauthenticated);
  });
});

describe("a server that is not set up for the connection", () => {
  it.each([
    ["the GitHub keys", createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, gitHubAppSlug: "huygen-example" })],
    ["the name of the GitHub App", createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, github: fakeGitHubKeys })],
  ])("offers no connection without %s and refuses to start one", async (_, without) => {
    const { headers } = await signedUp();

    expect(await without.activityConnections(headers, { github: installedOnAcme })).toEqual([]);
    expect(without.activity({ github: async () => [], linear: async () => [] })).toBeNull();
    await expect(without.startConnectingActivity("github", headers)).rejects.toThrow(ConnectionNotSetUp);
    const callback = new Request(`${appUrl}/api/auth/callback/github-activity?code=code&state=state`);
    expect((await without.handleProviderCallback(callback)).status).toBe(404);
  });
});
