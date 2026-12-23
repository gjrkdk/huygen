import { randomUUID } from "node:crypto";
import { accounts, and, asMemberUser, calendarDecisions, closeDatabase, createDatabase, eq, handledMoments, type CalendarProvider } from "@huygen/db";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import {
  fakeGoogle,
  fakeGoogleKeys,
  fakeMicrosoft,
  fakeMicrosoftKeys,
  googleProfile,
  microsoftProfile,
  type ProviderProfile,
} from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { ignoreActivitySuggestion, listActivitySuggestions } from "../tracking/activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "../tracking/activity/fake-activity-source";
import { CalendarAccessRefused, CalendarUnavailable, NoCalendarConnected, type CalendarEvent, type CalendarRange, type ReadCalendar } from "../tracking/calendar/calendar";
import { ignoreCalendarSuggestion, listCalendarSuggestions } from "../tracking/calendar/calendar-suggestions";
import { InvalidInput } from "../invalid-input";
import { GrantNotRevoked } from "./grant-revocation";
import { OnlySignInMethod, ProviderNotSetUp } from "./social-sign-in";
import { createIdentity, Unauthenticated } from "./identity";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const identity = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys, microsoft: fakeMicrosoftKeys });
const googleOnly = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys });
const withoutProviders = createIdentity(database, testIdentityOptions);
const range: CalendarRange = { from: new Date("2026-12-11T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };

const nothing: ReadCalendar = async () => [];

function event(title: string): CalendarEvent {
  return {
    id: randomUUID(),
    seriesId: null,
    title,
    allDay: false,
    startsAt: new Date("2026-12-18T09:00:00Z"),
    endsAt: new Date("2026-12-18T10:00:00Z"),
    declined: false,
    free: false,
  };
}

type FakeProvider = ReturnType<typeof fakeGoogle>;

interface ProviderCase {
  provider: CalendarProvider;
  fake: () => FakeProvider;
  profile: (email: string) => ProviderProfile;
  otherAddress: () => string;
}

const providerCases: ProviderCase[] = [
  { provider: "google", fake: fakeGoogle, profile: (email) => googleProfile(email), otherAddress: () => `${randomUUID()}@gmail.com` },
  { provider: "microsoft", fake: fakeMicrosoft, profile: (email) => microsoftProfile(email), otherAddress: () => `${randomUUID()}@outlook.com` },
];

async function signedIn(email = `${randomUUID()}@example.com`) {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password: "correct horse battery" });
  return { actor, headers: sessionHeaders(sessionCookies), sessionCookies };
}

type User = Awaited<ReturnType<typeof signedIn>>;

function statusesOf(connections: { provider: CalendarProvider; status: string }[]) {
  return Object.fromEntries(connections.map(({ provider, status }) => [provider, status]));
}

async function expireAccessTokenOf(userId: string, provider: CalendarProvider) {
  await database
    .update(accounts)
    .set({ accessTokenExpiresAt: new Date(Date.now() - 60_000) })
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, `${provider}-calendar`)));
}

function readersWith(readers: Partial<Record<CalendarProvider, ReadCalendar>>) {
  return { google: nothing, microsoft: nothing, ...readers };
}

describe.each(providerCases)("connecting the $provider calendar", ({ provider, fake, profile, otherAddress }) => {
  let oauth: FakeProvider;
  beforeEach(() => {
    oauth = fake();
  });
  afterEach(() => oauth.restore());

  async function connectCalendar({ headers, sessionCookies, actor }: User, email = actor.email) {
    const redirect = await identity.startConnectingCalendar(provider, headers);
    const approval = await oauth.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...sessionCookies, ...redirect.sessionCookies] }, profile(email));
    return { redirect, approval };
  }

  function seeing(tokens: string[]) {
    return identity.calendars(readersWith({ [provider]: async (accessToken: string) => (tokens.push(accessToken), []) }));
  }

  it("shows the calendar as connected, without making it a way to sign in", async () => {
    const user = await signedIn();
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("not_connected");

    const { approval } = await connectCalendar(user);

    expect(new URL(approval.location, appUrl).pathname).toBe("/profile");
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
    expect(await identity.signInMethods(user.headers)).toEqual(["password"]);
  });

  it("refuses to unlink the only way to sign in while the calendar is connected", async () => {
    const email = `${randomUUID()}@example.com`;
    const signUp = await oauth.approve(identity.handleProviderCallback, await identity.startProviderSignUp(provider, {}), profile(email));
    const sessionCookies = signUp.sessionCookies.filter((cookie) => cookie.includes("session_token"));
    const user: User = { actor: undefined as never, sessionCookies, headers: sessionHeaders(sessionCookies) };
    await connectCalendar(user, email);
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");

    await expect(identity.unlinkProvider(provider, user.headers)).rejects.toThrow(OnlySignInMethod);

    expect(await identity.signInMethods(user.headers)).toEqual([provider]);
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
  });

  it("unlinks the provider while a password remains and keeps the calendar connected", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const redirect = await identity.startLinkingProvider(provider, user.headers);
    const linked = await oauth.approve(
      identity.handleProviderCallback,
      { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] },
      profile(user.actor.email),
    );
    expect(new URL(linked.location, appUrl).pathname).toBe("/profile");
    expect(await identity.signInMethods(user.headers)).toEqual(["password", provider]);

    await identity.unlinkProvider(provider, user.headers);

    expect(await identity.signInMethods(user.headers)).toEqual(["password"]);
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
  });

  it("connects only the account of the user's own email address", async () => {
    const user = await signedIn();

    const { approval } = await connectCalendar(user, otherAddress());

    const back = new URL(approval.location, appUrl);
    expect(back.pathname).toBe("/profile");
    expect(back.searchParams.get("provider")).toBe(`${provider}-calendar`);
    expect(back.searchParams.get("error")).toBe("email_does_not_match");
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("not_connected");
  });

  it("reads the calendar with the access token, and refreshes it once it expired", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const tokens: string[] = [];
    const calendar = seeing(tokens);

    await calendar.eventsOf(user.actor.userId, range);
    await expireAccessTokenOf(user.actor.userId, provider);
    await calendar.eventsOf(user.actor.userId, range);

    expect(tokens).toHaveLength(2);
    expect(tokens[1]).toBe(oauth.refreshed.at(-1));
    expect(tokens[0]).not.toBe(tokens[1]);
  });

  it("keeps refreshing after many expiries", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const tokens: string[] = [];
    const calendar = seeing(tokens);

    for (let refresh = 0; refresh < 3; refresh += 1) {
      await expireAccessTokenOf(user.actor.userId, provider);
      await calendar.eventsOf(user.actor.userId, range);
    }

    expect(tokens).toEqual(oauth.refreshed);
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
  });

  it("shows the calendar as disconnected once its token no longer refreshes, until it is connected again", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const calendar = seeing([]);
    oauth.revokeEverything();
    await expireAccessTokenOf(user.actor.userId, provider);

    await expect(calendar.eventsOf(user.actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("disconnected");
    await connectCalendar(user);
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
    await expect(calendar.eventsOf(user.actor.userId, range)).resolves.toEqual([]);
  });

  it("stays connected when the provider cannot refresh the token for a moment", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const calendar = seeing([]);
    oauth.takeRefreshesDown();
    await expireAccessTokenOf(user.actor.userId, provider);

    await expect(calendar.eventsOf(user.actor.userId, range)).rejects.toThrow(CalendarUnavailable);

    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
  });

  it("refreshes the token once when the provider refuses an access token that had not expired yet", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const tokens: string[] = [];
    const calendar = identity.calendars(
      readersWith({
        [provider]: async (accessToken: string) => {
          tokens.push(accessToken);
          if (tokens.length === 1) throw new CalendarAccessRefused();
          return [];
        },
      }),
    );

    await expect(calendar.eventsOf(user.actor.userId, range)).resolves.toEqual([]);

    expect(tokens[1]).toBe(oauth.refreshed.at(-1));
    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("connected");
  });

  it("shows the calendar as disconnected once the provider refuses its access token", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const calendar = identity.calendars(
      readersWith({
        [provider]: async () => {
          throw new CalendarAccessRefused();
        },
      }),
    );

    await expect(calendar.eventsOf(user.actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("disconnected");
  });

  it("forgets its access when the user disconnects it, and shows no suggestions afterwards", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const calendar = seeing([]);

    await identity.disconnectCalendar(provider, user.headers);

    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("not_connected");
    await expect(calendar.eventsOf(user.actor.userId, range)).rejects.toThrow(NoCalendarConnected);
    expect(oauth.refreshRequests).toHaveLength(0);
  });

  it("keeps the user's decisions when the calendar is disconnected and connected again", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const standup = event("Standup");
    const workshop = event("Workshop");
    const calendar = identity.calendars(readersWith({ [provider]: async () => [standup, workshop] }));
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    await ignoreCalendarSuggestion(database, user.actor, calendar, { ...day, eventId: standup.id });

    await identity.disconnectCalendar(provider, user.headers);
    await connectCalendar(user);

    const suggestions = await listCalendarSuggestions(database, user.actor, calendar, day);
    expect(suggestions.map(({ title }) => title)).toEqual(["Workshop"]);
  });

  it("disconnects a calendar that already lost its access", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    oauth.revokeEverything();
    await expireAccessTokenOf(user.actor.userId, provider);
    await expect(seeing([]).eventsOf(user.actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    await identity.disconnectCalendar(provider, user.headers);

    expect(statusesOf(await identity.calendarConnections(user.headers))[provider]).toBe("not_connected");
  });

  it("gives the events with the calendar they come from", async () => {
    const user = await signedIn();
    await connectCalendar(user);
    const standup = event("Standup");

    const events = await identity.calendars(readersWith({ [provider]: async () => [standup] })).eventsOf(user.actor.userId, range);

    expect(events).toEqual([{ ...standup, calendar: provider, calendarName: null }]);
  });
});

describe("connecting the Google calendar", () => {
  let google: FakeProvider;
  beforeEach(() => {
    google = fakeGoogle();
  });
  afterEach(() => google.restore());

  it("asks Google for read access to the user's own events, offline, in a consent of its own", async () => {
    const { headers } = await signedIn();

    const redirect = await identity.startConnectingCalendar("google", headers);

    const authorization = new URL(redirect.redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authorization.searchParams.get("scope")!.split(" ")).toContain("https://www.googleapis.com/auth/calendar.events.owned.readonly");
    expect(authorization.searchParams.get("scope")!.split(" ")).not.toContain("profile");
    expect(authorization.searchParams.get("access_type")).toBe("offline");
    expect(authorization.searchParams.get("prompt")).toBe("consent");
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/google-calendar`);
  });
});

describe("disconnecting the Google calendar", () => {
  let google: FakeProvider;
  beforeEach(() => {
    google = fakeGoogle();
  });
  afterEach(() => google.restore());

  async function connected() {
    const user = await signedIn();
    const profile = googleProfile(user.actor.email);
    const redirect = await identity.startConnectingCalendar("google", user.headers);
    await google.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] }, profile);
    return { user, profile };
  }

  it("revokes Huygen's access at Google", async () => {
    const { user, profile } = await connected();

    await identity.disconnectCalendar("google", user.headers);

    expect(google.grantsOf(profile)).toEqual([{ revoked: true }]);
  });

  it("keeps the calendar connected when Google cannot be reached to revoke the access, so the user can try again", async () => {
    const { user, profile } = await connected();
    google.takeRevocationsDown();

    await expect(identity.disconnectCalendar("google", user.headers)).rejects.toThrow(GrantNotRevoked);

    expect(statusesOf(await identity.calendarConnections(user.headers)).google).toBe("connected");
    expect(google.grantsOf(profile)).toEqual([{ revoked: false }]);
  });

  it("keeps the calendar connected when Google refuses the revocation for another reason than an unknown token", async () => {
    const { user, profile } = await connected();
    google.refuseRevocations();

    await expect(identity.disconnectCalendar("google", user.headers)).rejects.toThrow(GrantNotRevoked);

    expect(statusesOf(await identity.calendarConnections(user.headers)).google).toBe("connected");
    expect(google.grantsOf(profile)).toEqual([{ revoked: false }]);
  });

  it("disconnects when the user revoked the access at Google already", async () => {
    const { user } = await connected();
    google.revokeEverything();

    await identity.disconnectCalendar("google", user.headers);

    expect(google.revocationRequests).toHaveLength(1);
    expect(statusesOf(await identity.calendarConnections(user.headers)).google).toBe("not_connected");
  });
});

describe("connecting the Microsoft calendar", () => {
  let microsoft: FakeProvider;
  beforeEach(() => {
    microsoft = fakeMicrosoft();
  });
  afterEach(() => microsoft.restore());

  it("asks Microsoft for Calendars.Read and offline_access, in a consent of its own for work and personal accounts", async () => {
    const { headers, actor } = await signedIn();

    const redirect = await identity.startConnectingCalendar("microsoft", headers);

    const authorization = new URL(redirect.redirectTo);
    const scopes = authorization.searchParams.get("scope")!.split(" ");
    expect(authorization.origin + authorization.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(scopes).toEqual(expect.arrayContaining(["Calendars.Read", "offline_access"]));
    expect(scopes).not.toContain("profile");
    expect(authorization.searchParams.get("login_hint")).toBe(actor.email);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/microsoft-calendar`);
  });

  it("shows the calendar as disconnected once Microsoft wants the user to sign in again", async () => {
    const user = await signedIn();
    const redirect = await identity.startConnectingCalendar("microsoft", user.headers);
    await microsoft.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] }, microsoftProfile(user.actor.email));
    microsoft.requireInteraction();
    await expireAccessTokenOf(user.actor.userId, "microsoft");

    await expect(identity.calendars(readersWith({})).eventsOf(user.actor.userId, range)).rejects.toThrow(NoCalendarConnected);

    expect(statusesOf(await identity.calendarConnections(user.headers)).microsoft).toBe("disconnected");
  });

  it("refreshes with the refresh token Microsoft gave last, for the calendar scopes", async () => {
    const user = await signedIn();
    const redirect = await identity.startConnectingCalendar("microsoft", user.headers);
    await microsoft.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] }, microsoftProfile(user.actor.email));
    const calendar = identity.calendars(readersWith({}));

    await expireAccessTokenOf(user.actor.userId, "microsoft");
    await calendar.eventsOf(user.actor.userId, range);
    await expireAccessTokenOf(user.actor.userId, "microsoft");
    await calendar.eventsOf(user.actor.userId, range);

    const [first, second] = microsoft.refreshRequests;
    expect(second!.get("refresh_token")).not.toBe(first!.get("refresh_token"));
    expect(second!.get("scope")!.split(" ")).toEqual(expect.arrayContaining(["Calendars.Read", "offline_access"]));
  });
});

describe("the calendars of a user", () => {
  async function connect(user: User, provider: CalendarProvider) {
    const oauth = provider === "google" ? fakeGoogle() : fakeMicrosoft();
    const profile = provider === "google" ? googleProfile(user.actor.email) : microsoftProfile(user.actor.email);
    const redirect = await identity.startConnectingCalendar(provider, user.headers);
    await oauth.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] }, profile);
    oauth.restore();
  }

  it("give the events of both Google and Microsoft when both are connected", async () => {
    const user = await signedIn();
    await connect(user, "google");
    await connect(user, "microsoft");
    const standup = event("Standup");
    const workshop = event("Workshop");

    const events = await identity.calendars({ google: async () => [standup], microsoft: async () => [workshop] }).eventsOf(user.actor.userId, range);

    expect(events).toEqual([
      { ...standup, calendar: "google", calendarName: null },
      { ...workshop, calendar: "microsoft", calendarName: null },
    ]);
    expect(await identity.calendarConnections(user.headers)).toEqual([
      { provider: "google", status: "connected" },
      { provider: "microsoft", status: "connected" },
    ]);
  });

  it("give the events of the one connected while the other is not", async () => {
    const user = await signedIn();
    await connect(user, "microsoft");
    const workshop = event("Workshop");

    const events = await identity.calendars(readersWith({ microsoft: async () => [workshop] })).eventsOf(user.actor.userId, range);

    expect(events).toEqual([{ ...workshop, calendar: "microsoft", calendarName: null }]);
  });

  it("are none for a user who did not connect one", async () => {
    const { actor } = await signedIn();

    await expect(identity.calendars(readersWith({})).eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);
  });

  it("offer only the providers whose keys are set", async () => {
    const { sessionCookies } = await googleOnly.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const headers = sessionHeaders(sessionCookies);

    expect(await googleOnly.calendarConnections(headers)).toEqual([{ provider: "google", status: "not_connected" }]);
    await expect(googleOnly.startConnectingCalendar("microsoft", headers)).rejects.toThrow(ProviderNotSetUp);
  });

  it("are not offered without keys", async () => {
    const { sessionCookies, actor } = await withoutProviders.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const headers = sessionHeaders(sessionCookies);

    expect(await withoutProviders.calendarConnections(headers)).toEqual([]);
    await expect(withoutProviders.calendars(readersWith({})).eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);
    await expect(withoutProviders.startConnectingCalendar("google", headers)).rejects.toThrow(ProviderNotSetUp);
  });
});

describe("deleting the account", () => {
  let google: FakeProvider;
  let microsoft: FakeProvider;
  beforeEach(() => {
    google = fakeGoogle();
    microsoft = fakeMicrosoft();
  });
  afterEach(() => {
    microsoft.restore();
    google.restore();
  });

  async function connectBoth(user: User, ofGoogle = googleProfile(user.actor.email)) {
    for (const [provider, oauth, profile] of [
      ["google", google, ofGoogle],
      ["microsoft", microsoft, microsoftProfile(user.actor.email)],
    ] as const) {
      const redirect = await identity.startConnectingCalendar(provider, user.headers);
      await oauth.approve(identity.handleProviderCallback, { ...redirect, sessionCookies: [...user.sessionCookies, ...redirect.sessionCookies] }, profile);
    }
  }

  function decisionsOf(userId: string) {
    return asMemberUser(database, userId, (transaction) => transaction.select().from(calendarDecisions).where(eq(calendarDecisions.userId, userId)));
  }

  it("revokes every grant at the providers and deletes the user's decisions", async () => {
    const profile = googleProfile();
    const signedUp = await google.approve(identity.handleProviderCallback, await identity.startProviderSignUp("google", {}), profile);
    const sessionCookies = signedUp.sessionCookies.filter((cookie) => !cookie.includes("Max-Age=0"));
    const headers = sessionHeaders(sessionCookies);
    const actor = await identity.authenticate(headers);
    await connectBoth({ actor, headers, sessionCookies }, profile);
    const standup = event("Standup");
    const calendar = identity.calendars({ google: async () => [standup], microsoft: async () => [] });
    await ignoreCalendarSuggestion(database, actor, calendar, { date: "2026-12-18", timeZone: "Europe/Amsterdam", eventId: standup.id });

    await identity.deleteAccount(headers, { email: actor.email });

    expect(google.grantsOf(profile)).toEqual([{ revoked: true }, { revoked: true }]);
    expect(await decisionsOf(actor.userId)).toEqual([]);
    await expect(calendar.eventsOf(actor.userId, range)).rejects.toThrow(NoCalendarConnected);
  });

  it("deletes which moments of the user's activity were handled", async () => {
    const { actor, headers } = await signedIn();
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const activity = fakeActivitySource();
    activity.connect(actor.userId, [activityMoment({ at: "2026-12-18T08:32:00Z" }), activityMoment({ at: "2026-12-18T08:58:00Z" })]);
    const sources = { activity, calendar: null };
    const { suggestions: [block] } = await listActivitySuggestions(database, actor, sources, day);
    await ignoreActivitySuggestion(database, actor, sources, { ...day, id: block!.id });
    const handled = () => asMemberUser(database, actor.userId, (transaction) => transaction.select().from(handledMoments));
    expect(await handled()).toHaveLength(2);

    await identity.deleteAccount(headers, { email: actor.email });

    expect(await handled()).toEqual([]);
  });

  it("deletes the account when Google cannot be reached to revoke its access", async () => {
    const user = await signedIn();
    await connectBoth(user);
    google.takeRevocationsDown();

    await identity.deleteAccount(user.headers, { email: user.actor.email });

    await expect(identity.session(user.headers)).rejects.toThrow(Unauthenticated);
    expect(google.revocationRequests).toHaveLength(1);
  });

  it("revokes nothing when the account cannot be deleted", async () => {
    const user = await signedIn();
    await connectBoth(user);

    await expect(identity.deleteAccount(user.headers, { email: "someone-else@example.com" })).rejects.toThrow(InvalidInput);

    expect(google.revocationRequests).toHaveLength(0);
    expect(statusesOf(await identity.calendarConnections(user.headers)).google).toBe("connected");
  });
});
