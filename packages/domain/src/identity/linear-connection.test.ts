import { randomUUID } from "node:crypto";
import { accounts, and, closeDatabase, createDatabase, eq } from "@huygen/db";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { fakeGitHubKeys, fakeLinear, fakeLinearKeys, linearProfile, type ProviderProfile } from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { ActivityAccessRefused, ActivityUnavailable, NoActivitySourceConnected, type ReadActivity } from "../tracking/activity/activity-source";
import { ignoreActivitySuggestion, listActivitySuggestions } from "../tracking/activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "../tracking/activity/fake-activity-source";
import { keptActivity } from "../tracking/activity/kept-activity";
import { ConnectionNotSetUp } from "./activity-connections";
import { createIdentity, type Actor } from "./identity";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const kept = keptActivity();
const identity = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, linear: fakeLinearKeys, keptActivity: kept });
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const moments = [
  activityMoment({ source: "linear", at: "2026-12-18T08:32:00Z" }),
  activityMoment({ source: "linear", at: "2026-12-18T08:58:00Z" }),
];

let linear: ReturnType<typeof fakeLinear>;
beforeEach(() => {
  linear = fakeLinear();
});
afterEach(() => {
  linear.restore();
  vi.restoreAllMocks();
});

async function signedUp() {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return { actor, sessionCookies, headers: sessionHeaders(sessionCookies) };
}

type User = Awaited<ReturnType<typeof signedUp>>;

async function connect({ headers, sessionCookies }: User, profile: ProviderProfile = linearProfile()) {
  const redirect = await identity.startConnectingActivity("linear", headers);
  return linear.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...sessionCookies, ...redirect.sessionCookies] }, profile);
}

function connectionsOf({ headers }: User, of = identity) {
  return of.activityConnections(headers, { github: async () => [] });
}

function suggestionsOf(actor: Actor, read: ReadActivity) {
  return listActivitySuggestions(database, actor, { activity: identity.activity({ github: async () => [], linear: read })!, calendar: null }, day);
}

function ofTheConnection(userId: string) {
  return and(eq(accounts.userId, userId), eq(accounts.providerId, "linear-activity"));
}

async function expireAccessTokenOf(userId: string) {
  await database
    .update(accounts)
    .set({ accessTokenExpiresAt: new Date(Date.now() - 60_000) })
    .where(ofTheConnection(userId));
}

const connected = [{ provider: "linear", status: "connected" }];
const disconnected = [{ provider: "linear", status: "disconnected" }];
const notConnected = [{ provider: "linear", status: "not_connected" }];

describe("connecting Linear for suggestions", () => {
  it("asks Linear for read access only, and comes back to an address of its own", async () => {
    const { headers } = await signedUp();

    const { redirectTo } = await identity.startConnectingActivity("linear", headers);

    const authorization = new URL(redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://linear.app/oauth/authorize");
    expect(authorization.searchParams.get("client_id")).toBe(fakeLinearKeys.clientId);
    expect(authorization.searchParams.get("scope")).toBe("read");
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/linear-activity`);
  });

  it("connects a Linear account of another address, which is no way to sign in", async () => {
    const user = await signedUp();
    expect(await connectionsOf(user)).toEqual(notConnected);

    const { location } = await connect(user);

    expect(location).toBe("/profile");
    expect(await connectionsOf(user)).toEqual(connected);
    expect(await identity.signInMethods(user.headers)).toEqual(["password"]);
    expect(identity.signInProviders()).toEqual([]);
  });

  it("refuses a Linear account that is connected to another Huygen account", async () => {
    const profile = linearProfile();
    await connect(await signedUp(), profile);
    const second = await signedUp();

    const { location } = await connect(second, profile);

    const back = new URL(location, appUrl);
    expect(back.pathname).toBe("/profile");
    expect(back.searchParams.get("provider")).toBe("linear-activity");
    expect(back.searchParams.get("error")).toBe("account_already_linked_to_different_user");
    expect(await connectionsOf(second)).toEqual(notConnected);
  });

  it("replaces the Linear account connected before, and revokes it", async () => {
    const user = await signedUp();
    const before = linearProfile();
    await connect(user, before);

    await connect(user);

    expect(linear.grantsOf(before)).toEqual([{ revoked: true }]);
    expect(await connectionsOf(user)).toEqual(connected);
  });

  it("stands next to GitHub, and is off without the Linear keys", async () => {
    const user = await signedUp();
    const both = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, github: fakeGitHubKeys, gitHubAppSlug: "huygen-example", linear: fakeLinearKeys });
    const withoutKeys = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, github: fakeGitHubKeys, gitHubAppSlug: "huygen-example" });

    expect((await connectionsOf(user, both)).map(({ provider }) => provider)).toEqual(["github", "linear"]);
    expect((await connectionsOf(user, withoutKeys)).map(({ provider }) => provider)).toEqual(["github"]);
    await expect(withoutKeys.startConnectingActivity("linear", user.headers)).rejects.toThrow(ConnectionNotSetUp);
    const callback = new Request(`${appUrl}/api/auth/callback/linear-activity?code=code&state=state`);
    expect((await withoutKeys.handleProviderCallback(callback)).status).toBe(404);
  });
});

describe("the tokens of the Linear connection", () => {
  it("are refreshed on use, and the new refresh token of every refresh is kept", async () => {
    const { actor, ...user } = await signedUp();
    await connect({ actor, ...user });
    const tokens: string[] = [];

    for (let use = 0; use < 3; use += 1) {
      await expireAccessTokenOf(actor.userId);
      kept.forget(actor.userId);
      expect((await suggestionsOf(actor, async (accessToken) => (tokens.push(accessToken), moments))).suggestions).toHaveLength(1);
    }

    expect(tokens).toEqual(linear.refreshed);
    expect(new Set(tokens).size).toBe(3);
  });

  it("show the connection as disconnected once they no longer refresh, until it is connected again", async () => {
    const user = await signedUp();
    const profile = linearProfile();
    await connect(user, profile);
    linear.revokeEverything();
    await expireAccessTokenOf(user.actor.userId);

    expect(await connectionsOf(user)).toEqual(disconnected);
    await expect(suggestionsOf(user.actor, async () => moments)).rejects.toThrow(NoActivitySourceConnected);

    await connect(user, profile);
    expect(await connectionsOf(user)).toEqual(connected);
  });

  it("show the connection as disconnected once Linear refuses them while reading", async () => {
    const user = await signedUp();
    await connect(user);

    await expect(suggestionsOf(user.actor, () => Promise.reject(new ActivityAccessRefused()))).rejects.toThrow(NoActivitySourceConnected);

    expect(await connectionsOf(user)).toEqual(disconnected);
  });

  it("stay when Linear cannot be reached, which the suggestions name", async () => {
    const user = await signedUp();
    await connect(user);
    const unreachable = () => Promise.reject(new ActivityUnavailable());

    expect(await suggestionsOf(user.actor, unreachable)).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["linear"] });
    linear.takeRefreshesDown();
    await expireAccessTokenOf(user.actor.userId);

    expect(await connectionsOf(user)).toEqual(connected);
  });
});

describe("ending the Linear connection", () => {
  it("revokes the grant at Linear, deletes the tokens and keeps what the user decided", async () => {
    const user = await signedUp();
    const profile = linearProfile();
    await connect(user, profile);
    const activity = fakeActivitySource();
    activity.connect(user.actor.userId, moments);
    const sources = { activity, calendar: null };
    const { suggestions: [block] } = await listActivitySuggestions(database, user.actor, sources, day);
    await ignoreActivitySuggestion(database, user.actor, sources, { ...day, id: block!.id });
    await expireAccessTokenOf(user.actor.userId);

    await identity.disconnectActivity("linear", user.headers);

    expect(linear.grantsOf(profile)).toEqual([{ revoked: true }]);
    expect(linear.revocationRequests.map((request) => request.get("token_type_hint"))).toEqual(["refresh_token", "access_token"]);
    expect(await database.select().from(accounts).where(ofTheConnection(user.actor.userId))).toEqual([]);
    expect(await connectionsOf(user)).toEqual(notConnected);
    expect((await listActivitySuggestions(database, user.actor, sources, day)).suggestions).toEqual([]);
  });

  it("goes on when Linear does not revoke the grant, and logs it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await signedUp();
    await connect(user);
    linear.takeRevocationsDown();

    await identity.disconnectActivity("linear", user.headers);

    expect(logged).toHaveBeenCalledWith("A grant could not be revoked at its provider:", expect.any(Error));
    expect(await connectionsOf(user)).toEqual(notConnected);
  });

  it("logs nothing when the user withdrew the access at Linear before", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await signedUp();
    await connect(user);
    linear.revokeEverything();

    await identity.disconnectActivity("linear", user.headers);

    expect(linear.revocationRequests).toHaveLength(2);
    expect(logged).not.toHaveBeenCalled();
  });

  it("comes with deleting the account", async () => {
    const user = await signedUp();
    const profile = linearProfile();
    await connect(user, profile);

    await identity.deleteAccount(user.headers, { email: user.actor.email });

    expect(linear.grantsOf(profile)).toEqual([{ revoked: true }]);
    expect(await database.select().from(accounts).where(eq(accounts.userId, user.actor.userId))).toEqual([]);
  });
});
