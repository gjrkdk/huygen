import { calendarEvent, fakeCalendar } from "@huygen/domain";
import { fakeGoogle, fakeGoogleKeys, fakeMicrosoft, fakeMicrosoftKeys, googleProfile, microsoftProfile } from "@huygen/domain/fake-sign-in-providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, sharedDatabaseOptions, signUp } from "./api";

const calendar = fakeCalendar();
const withCalendar = createApi({ ...sharedDatabaseOptions, calendar });

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

function send(method: string, path: string, body: unknown, cookie: string, on = withCalendar) {
  return on.request(path, { method, headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
}

function get(path: string, cookie: string, on = withCalendar) {
  return on.request(path, { headers: { cookie } });
}

async function projectFor(cookie: string) {
  const client = (await (await send("POST", "/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string };
}

const suggestionsOfTheDay = `/v1/calendar-suggestions?date=${day.date}&timeZone=${encodeURIComponent(day.timeZone)}`;

describe("/v1/calendar-suggestions", () => {
  it("lists the suggestions of a day, approves one into an hour and ignores another", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const [workshop, standup] = [
      calendarEvent({ title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" }),
      calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" }),
    ];
    calendar.connect(session.user.id, [workshop, standup]);

    const listed = await get(suggestionsOfTheDay, cookie);
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      suggestions: [
        {
          eventId: standup.id,
          calendar: "google",
          calendarName: null,
          title: "Standup",
          date: "2026-12-18",
          start: "09:00",
          end: "09:15",
          minutes: 15,
          startsAt: "2026-12-18T08:00:00.000Z",
          endsAt: "2026-12-18T08:15:00.000Z",
          projectId: null,
          taskId: null,
        },
        expect.objectContaining({ eventId: workshop.id, title: "Acme workshop", start: "14:00", end: "15:30" }),
      ],
    });

    const approved = await send("POST", `/v1/calendar-suggestions/${workshop.id}/approve`, { ...day, projectId: project.id }, cookie);
    expect(approved.status).toBe(201);
    expect(await approved.json()).toMatchObject({ note: "Acme workshop", durationMinutes: 90, source: "calendar", sourceApp: null });

    const ignored = await send("POST", `/v1/calendar-suggestions/${standup.id}/ignore`, day, cookie);
    expect(ignored.status).toBe(204);
    expect(await (await get(suggestionsOfTheDay, cookie)).json()).toEqual({ suggestions: [] });

    const again = await send("POST", `/v1/calendar-suggestions/${standup.id}/ignore`, day, cookie);
    expect(again.status).toBe(404);
  });

  it("approves a changed suggestion, then suggests its project again and approves all of a day that have one", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const [monday, friday, lunch] = [
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" }),
      calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T10:00:00Z" }),
      calendarEvent({ title: "Lunch", startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T12:00:00Z" }),
    ];
    calendar.connect(session.user.id, [monday, friday, lunch]);

    const changed = await send(
      "POST",
      `/v1/calendar-suggestions/${monday.id}/approve`,
      { ...day, projectId: project.id, taskId: null, start: "10:30", end: "11:00", note: "Weekly, short" },
      cookie,
    );
    expect(changed.status).toBe(201);
    expect(await changed.json()).toMatchObject({ note: "Weekly, short", durationMinutes: 30, startsAt: "2026-12-14T09:30:00.000Z" });
    const listed = (await (await get(suggestionsOfTheDay, cookie)).json()) as { suggestions: { eventId: string; projectId: string | null }[] };
    expect(listed.suggestions.map(({ eventId, projectId }) => [eventId, projectId])).toEqual([
      [friday.id, project.id],
      [lunch.id, null],
    ]);

    const all = await send("POST", "/v1/calendar-suggestions/approve-all", day, cookie);

    expect(all.status).toBe(201);
    expect(await all.json()).toEqual({ timeEntries: [expect.objectContaining({ note: "Weekly", durationMinutes: 60, source: "calendar" })] });
    expect(((await (await get(suggestionsOfTheDay, cookie)).json()) as { suggestions: unknown[] }).suggestions).toEqual([
      expect.objectContaining({ eventId: lunch.id }),
    ]);
  });

  it("approves a suggestion with another task, other times and another note", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const task = (await (await send("POST", "/v1/tasks", { name: "Meetings", billable: true }, cookie)).json()) as { id: string };
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [task.id] }, cookie);
    const workshop = calendarEvent({ title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(session.user.id, [workshop]);

    const approved = await send(
      "POST",
      `/v1/calendar-suggestions/${workshop.id}/approve`,
      { ...day, projectId: project.id, taskId: task.id, start: "14:15", end: "16:00", note: "Workshop and follow up" },
      cookie,
    );

    expect(approved.status).toBe(201);
    expect(await approved.json()).toMatchObject({
      note: "Workshop and follow up",
      durationMinutes: 105,
      startsAt: "2026-12-18T13:15:00.000Z",
      task: { id: task.id },
      source: "calendar",
    });
  });

  it("answers which field is wrong when the times are not a start and an end", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const workshop = calendarEvent({ startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" });
    calendar.connect(session.user.id, [workshop]);

    const refused = await send("POST", `/v1/calendar-suggestions/${workshop.id}/approve`, { ...day, projectId: project.id, start: "15:00", end: "14:00" }, cookie);

    expect(refused.status).toBe(422);
    expect(await (await get(suggestionsOfTheDay, cookie)).json()).toMatchObject({ suggestions: [{ eventId: workshop.id }] });
  });

  it("asks for a date and a time zone", async () => {
    const { cookie, session } = await signUp();
    calendar.connect(session.user.id, []);

    const response = await get("/v1/calendar-suggestions?date=tomorrow&timeZone=Nowhere", cookie);

    expect(response.status).toBe(422);
  });

  it("answers that no calendar is connected without Google keys, and offers no calendar to connect", async () => {
    const { cookie } = await signUp();

    const suggestions = await get(suggestionsOfTheDay, cookie, api);
    const calendars = await get("/v1/profile/calendars", cookie, api);
    const connecting = await send("POST", "/v1/profile/calendars/google", {}, cookie, api);

    expect(suggestions.status).toBe(409);
    expect(await suggestions.json()).toEqual({ error: "No calendar is connected. Connect your calendar from your profile." });
    expect(await calendars.json()).toEqual({ calendars: [] });
    expect(connecting.status).toBe(404);
  });
});

describe("the Google calendar over the API", () => {
  let google: ReturnType<typeof fakeGoogle>;
  beforeEach(() => {
    google = fakeGoogle();
  });
  afterEach(() => google.restore());

  it("connects the calendar from the profile, shows it connected and reads its events with the token", async () => {
    const tokens: string[] = [];
    const googleApi = createApi({
      ...sharedDatabaseOptions,
      baseUrl: "http://localhost",
      google: fakeGoogleKeys,
      readGoogleCalendar: async (accessToken) => {
        tokens.push(accessToken);
        return [calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" })];
      },
    });
    const { cookie, email } = await signUp();
    expect(await (await get("/v1/profile/calendars", cookie, googleApi)).json()).toEqual({ calendars: [{ provider: "google", status: "not_connected" }] });
    expect((await get(suggestionsOfTheDay, cookie, googleApi)).status).toBe(409);

    const started = await send("POST", "/v1/profile/calendars/google", {}, cookie, googleApi);
    const { redirectTo } = (await started.json()) as { redirectTo: string };
    const { location } = await google.approve(
      (request) => googleApi.request(request),
      { redirectTo, sessionCookies: [cookie, ...started.headers.getSetCookie()] },
      googleProfile(email),
    );

    expect(location).toBe("/profile");
    expect(await (await get("/v1/profile/calendars", cookie, googleApi)).json()).toEqual({ calendars: [{ provider: "google", status: "connected" }] });
    const listed = (await (await get(suggestionsOfTheDay, cookie, googleApi)).json()) as { suggestions: { title: string }[] };
    expect(listed.suggestions.map(({ title }) => title)).toEqual(["Standup"]);
    expect(tokens).toHaveLength(1);

    const disconnected = await send("DELETE", "/v1/profile/calendars/google", {}, cookie, googleApi);
    expect(disconnected.status).toBe(204);
    expect(google.revocationRequests).toHaveLength(1);
    expect(await (await get("/v1/profile/calendars", cookie, googleApi)).json()).toEqual({ calendars: [{ provider: "google", status: "not_connected" }] });
    expect((await get(suggestionsOfTheDay, cookie, googleApi)).status).toBe(409);
  });

  it("answers that Google could not be reached when it cannot revoke the access", async () => {
    const googleApi = createApi({ ...sharedDatabaseOptions, baseUrl: "http://localhost", google: fakeGoogleKeys, readGoogleCalendar: async () => [] });
    const { cookie, email } = await signUp();
    const started = await send("POST", "/v1/profile/calendars/google", {}, cookie, googleApi);
    const { redirectTo } = (await started.json()) as { redirectTo: string };
    await google.approve((request) => googleApi.request(request), { redirectTo, sessionCookies: [cookie, ...started.headers.getSetCookie()] }, googleProfile(email));
    google.takeRevocationsDown();

    const disconnected = await send("DELETE", "/v1/profile/calendars/google", {}, cookie, googleApi);

    expect(disconnected.status).toBe(503);
    expect(await disconnected.json()).toEqual({ error: "Huygen could not reach Google to revoke its access. Try again in a moment." });
  });
});

describe("the Microsoft calendar over the API", () => {
  let microsoft: ReturnType<typeof fakeMicrosoft>;
  afterEach(() => microsoft.restore());

  it("connects next to Google, and suggests the events of both", async () => {
    const graphId = "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RgAAEg==";
    const bothApi = createApi({
      ...sharedDatabaseOptions,
      baseUrl: "http://localhost",
      google: fakeGoogleKeys,
      microsoft: fakeMicrosoftKeys,
      readGoogleCalendar: async () => [calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" })],
      readMicrosoftCalendar: async () => [
        calendarEvent({ id: graphId, title: "Acme workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" }),
      ],
    });
    const { cookie, email } = await signUp();
    async function connect(provider: "google" | "microsoft") {
      const started = await send("POST", `/v1/profile/calendars/${provider}`, {}, cookie, bothApi);
      const { redirectTo } = (await started.json()) as { redirectTo: string };
      const oauth = provider === "google" ? fakeGoogle() : fakeMicrosoft();
      const { location } = await oauth.approve(
        (request) => bothApi.request(request),
        { redirectTo, sessionCookies: [cookie, ...started.headers.getSetCookie()] },
        provider === "google" ? googleProfile(email) : microsoftProfile(email),
      );
      if (provider === "google") oauth.restore();
      else microsoft = oauth;
      return location;
    }

    expect(await connect("google")).toBe("/profile");
    expect(await connect("microsoft")).toBe("/profile");

    expect(await (await get("/v1/profile/calendars", cookie, bothApi)).json()).toEqual({
      calendars: [
        { provider: "google", status: "connected" },
        { provider: "microsoft", status: "connected" },
      ],
    });
    const listed = (await (await get(suggestionsOfTheDay, cookie, bothApi)).json()) as { suggestions: { title: string; calendar: string }[] };
    expect(listed.suggestions.map(({ title, calendar: from }) => ({ title, from }))).toEqual([
      { title: "Standup", from: "google" },
      { title: "Acme workshop", from: "microsoft" },
    ]);

    const ignored = await send("POST", `/v1/calendar-suggestions/${encodeURIComponent(graphId)}/ignore`, day, cookie, bothApi);
    expect(ignored.status).toBe(204);
    const left = (await (await get(suggestionsOfTheDay, cookie, bothApi)).json()) as { suggestions: { title: string }[] };
    expect(left.suggestions.map(({ title }) => title)).toEqual(["Standup"]);
  });
});
