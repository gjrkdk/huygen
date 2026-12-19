import { randomUUID } from "node:crypto";
import { accounts, and, closeDatabase, createDatabase, eq } from "@huygen/db";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { fakeGoogle, fakeGoogleKeys, googleProfile, type ProviderProfile } from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { CalendarAccessRefused, CalendarUnavailable, NoCalendarConnected, type CalendarRange } from "../tracking/calendar/calendar";
import { ProviderNotSetUp } from "./social-sign-in";
import { createIdentity } from "./identity";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const identity = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys });
const withoutGoogle = createIdentity(database, testIdentityOptions);
const calendarScope = "https://www.googleapis.com/auth/calendar.events.owned.readonly";
const range: CalendarRange = { from: new Date("2026-12-11T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };

let google: ReturnType<typeof fakeGoogle>;
beforeEach(() => {
  google = fakeGoogle();
});
afterEach(() => google.restore());

async function signedIn(email = `${randomUUID()}@example.com`) {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password: "correct horse battery" });
  return { actor, headers: sessionHeaders(sessionCookies), sessionCookies, googleAccount: googleProfile(email) };
}

async function connectCalendar(
  { headers, sessionCookies, googleAccount }: { headers: Headers; sessionCookies: string[]; googleAccount: ProviderProfile },
  email: string,
) {
  const redirect = await identity.startConnectingGoogleCalendar(headers);
  const approval = await google.approve(
    identity.handleProviderCallback,
    { ...redirect, sessionCookies: [...sessionCookies, ...redirect.sessionCookies] },
    { ...googleAccount, email },
  );
  return { redirect, approval };
}

function readerSeeing(tokens: string[], answer: () => Promise<[]> = async () => []) {
  return async (accessToken: string) => {
    tokens.push(accessToken);
    return answer();
  };
}

async function expireAccessTokenOf(userId: string) {
  await database.update(accounts).set({ accessTokenExpiresAt: new Date(Date.now() - 60_000) }).where(and(eq(accounts.userId, userId), eq(accounts.providerId, "google-calendar")));
}

describe("connecting the Google calendar", () => {
  it("asks Google for read access to the user's own events, offline, in a consent of its own", async () => {
    const user = await signedIn();
    const { actor } = user;

    const { redirect } = await connectCalendar(user, actor.email);

    const authorization = new URL(redirect.redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authorization.searchParams.get("scope")!.split(" ")).toContain(calendarScope);
    expect(authorization.searchParams.get("scope")!.split(" ")).not.toContain("profile");
    expect(authorization.searchParams.get("access_type")).toBe("offline");
    expect(authorization.searchParams.get("prompt")).toBe("consent");
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/google-calendar`);
  });

  it("shows the calendar as connected, without making Google a way to sign in", async () => {
    const user = await signedIn();
    const { actor, headers } = user;
    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "not_connected" }]);

    const { approval } = await connectCalendar(user, actor.email);

    expect(new URL(approval.location, appUrl).pathname).toBe("/profile");
    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "connected" }]);
    expect(await identity.signInMethods(headers)).toEqual(["password"]);
  });

  it("connects only the Google account of the user's own email address", async () => {
    const user = await signedIn();

    const { approval } = await connectCalendar(user, `${randomUUID()}@gmail.com`);

    const back = new URL(approval.location, appUrl);
    expect(back.pathname).toBe("/profile");
    expect(back.searchParams.get("provider")).toBe("google-calendar");
    expect(back.searchParams.get("error")).toBe("email_does_not_match");
    expect(await identity.calendarConnections(user.headers)).toEqual([{ provider: "google", status: "not_connected" }]);
  });

  it("reads the calendar with the access token, and refreshes it once it expired", async () => {
    const user = await signedIn();
    const { actor } = user;
    await connectCalendar(user, actor.email);
    const tokens: string[] = [];
    const calendar = identity.googleCalendar(readerSeeing(tokens));

    await calendar.eventsOf(actor.userId, range);
    await expireAccessTokenOf(actor.userId);
    await calendar.eventsOf(actor.userId, range);

    expect(tokens).toHaveLength(2);
    expect(tokens[1]).toBe(google.refreshed.at(-1));
    expect(tokens[0]).not.toBe(tokens[1]);
  });

  it("shows the calendar as disconnected once its token no longer refreshes, until it is connected again", async () => {
    const user = await signedIn();
    const { actor, headers } = user;
    await connectCalendar(user, actor.email);
    const calendar = identity.googleCalendar(readerSeeing([]));
    google.revokeEverything();
    await expireAccessTokenOf(actor.userId);

    await expect(calendar.eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "disconnected" }]);
    await connectCalendar(user, actor.email);
    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "connected" }]);
    await expect(calendar.eventsOf(actor.userId, range)).resolves.toEqual([]);
  });

  it("stays connected when Google cannot refresh the token for a moment", async () => {
    const user = await signedIn();
    await connectCalendar(user, user.actor.email);
    const calendar = identity.googleCalendar(readerSeeing([]));
    google.takeRefreshesDown();
    await expireAccessTokenOf(user.actor.userId);

    await expect(calendar.eventsOf(user.actor.userId, range)).rejects.toThrow(CalendarUnavailable);

    expect(await identity.calendarConnections(user.headers)).toEqual([{ provider: "google", status: "connected" }]);
  });

  it("refreshes the token once when Google refuses an access token that had not expired yet", async () => {
    const user = await signedIn();
    const { actor, headers } = user;
    await connectCalendar(user, actor.email);
    const tokens: string[] = [];
    const calendar = identity.googleCalendar(async (accessToken) => {
      tokens.push(accessToken);
      if (tokens.length === 1) throw new CalendarAccessRefused();
      return [];
    });

    await expect(calendar.eventsOf(actor.userId, range)).resolves.toEqual([]);

    expect(tokens[1]).toBe(google.refreshed.at(-1));
    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "connected" }]);
  });

  it("shows the calendar as disconnected once Google refuses its access token", async () => {
    const user = await signedIn();
    const { actor, headers } = user;
    await connectCalendar(user, actor.email);
    const calendar = identity.googleCalendar(async () => {
      throw new CalendarAccessRefused();
    });

    await expect(calendar.eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    expect(await identity.calendarConnections(headers)).toEqual([{ provider: "google", status: "disconnected" }]);
  });

  it("has no calendar for a user who did not connect one", async () => {
    const { actor } = await signedIn();

    await expect(identity.googleCalendar(readerSeeing([])).eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);
  });

  it("is not offered without Google keys", async () => {
    const { sessionCookies } = await withoutGoogle.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const headers = sessionHeaders(sessionCookies);

    expect(await withoutGoogle.calendarConnections(headers)).toEqual([]);
    await expect(withoutGoogle.startConnectingGoogleCalendar(headers)).rejects.toThrow(ProviderNotSetUp);
  });
});
