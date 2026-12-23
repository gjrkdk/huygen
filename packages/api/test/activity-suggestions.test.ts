import { activityMoment, ActivityUnavailable, calendarEvent, combinedActivity, fakeCalendar } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { activityFrom, calendarFrom, createApi } from "../src/index";
import { api, sharedDatabaseOptions, signUp } from "./api";

const calendar = fakeCalendar();
const withActivity = createApi({ ...sharedDatabaseOptions, calendar, activity: activityFrom({ ACTIVITY_SOURCE: "fake" }) });

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const suggestionsOfTheDay = `/v1/activity-suggestions?date=${day.date}&timeZone=${encodeURIComponent(day.timeZone)}`;

function send(path: string, body: unknown, cookie: string, on = withActivity) {
  return on.request(path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
}

async function listed(cookie: string) {
  const response = await withActivity.request(suggestionsOfTheDay, { headers: { cookie } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { suggestions: { id: string; kind: string; date: string; start?: string; end?: string; projectId: string | null }[] }).suggestions;
}

function timesOf({ kind, start, end }: { kind: string; start?: string; end?: string }) {
  return kind === "block" ? `${start} to ${end}` : kind;
}

async function projectFor(cookie: string) {
  const client = (await (await send("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await send("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string };
}

describe("/v1/activity-suggestions", () => {
  it("lists the blocks around the suggested events, approves one, changes and approves one, and ignores one", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    calendar.connect(session.user.id, [calendarEvent({ title: "Weekly", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);

    const suggestions = await listed(cookie);

    expect(suggestions.map((suggestion) => `${suggestion.date} ${timesOf(suggestion)}`)).toEqual([
      "2026-12-17 13:05 to 13:45",
      "2026-12-18 09:15 to 10:45",
      "2026-12-18 12:05 to 12:55",
      "2026-12-18 15:50 to 16:20",
      "2026-12-18 moment_question",
    ]);
    expect(suggestions[2]).toEqual({
      id: expect.any(String),
      kind: "block",
      date: "2026-12-18",
      start: "12:05",
      end: "12:55",
      minutes: 50,
      startsAt: "2026-12-18T11:05:00.000Z",
      endsAt: "2026-12-18T11:55:00.000Z",
      note: "Discount codes",
      projectId: null,
      taskId: null,
      places: [{ kind: "linear_project", id: "northwind-shop", name: "Northwind shop" }, { kind: "linear_team", id: "northwind", name: "Northwind" }],
      moments: [
        {
          at: "2026-12-18T11:20:00.000Z",
          time: "12:20",
          kind: "status_change",
          source: "linear",
          agent: null,
          place: "Northwind shop",
          title: "Discount codes",
          url: "https://example.com/activity",
          madeWithAgent: false,
        },
        expect.objectContaining({ time: "12:55", kind: "comment" }),
      ],
    });
    const [yesterday, morning, noon, afternoon, evening] = suggestions.map(({ id }) => `/v1/activity-suggestions/${id}`);

    const approved = await send(`${morning}/approve`, { ...day, projectId: project.id }, cookie);
    expect(approved.status).toBe(201);
    expect(await approved.json()).toMatchObject({ note: "Repair the login on Safari, Rename the settings", durationMinutes: 90, source: "activity", sourceApp: null });

    const changed = await send(`${noon}/approve`, { ...day, projectId: project.id, start: "12:00", end: "13:00", note: "Discounts" }, cookie);
    expect(await changed.json()).toMatchObject({ note: "Discounts", durationMinutes: 60, startsAt: "2026-12-18T11:00:00.000Z" });

    expect((await send(`${yesterday}/ignore`, day, cookie)).status).toBe(204);
    expect((await send(`${yesterday}/ignore`, day, cookie)).status).toBe(404);
    const left = await listed(cookie);
    expect(left.map(timesOf)).toEqual(["gap_question", "15:50 to 16:20", "moment_question"]);
    expect(left.slice(1).map(({ id }) => `/v1/activity-suggestions/${id}`)).toEqual([afternoon, evening]);
  });

  it("lists a commit made with a coding agent under the block around it, marked, and nowhere else", async () => {
    const { cookie, session } = await signUp();
    calendar.connect(session.user.id, []);

    const response = await withActivity.request(suggestionsOfTheDay, { headers: { cookie } });
    const { suggestions } = (await response.json()) as { suggestions: { start?: string; moments: { time: string; madeWithAgent: boolean }[] }[] };

    expect(suggestions.flatMap(({ start, moments }) => moments.filter(({ madeWithAgent }) => madeWithAgent).map(({ time }) => `${time} in ${start}`))).toEqual(["10:05 in 09:15"]);
  });

  it("lists a single moment as a question without times, which takes a duration or a start and an end as its answer", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    calendar.connect(session.user.id, []);
    const question = (await listed(cookie)).find(({ kind }) => kind === "moment_question")!;
    const path = `/v1/activity-suggestions/${question.id}/approve`;

    expect(question).toEqual({
      id: expect.any(String),
      kind: "moment_question",
      date: "2026-12-18",
      note: "Login fails on Firefox",
      projectId: null,
      taskId: null,
      places: [{ kind: "repository", id: "acme/portal", name: "acme/portal" }],
      moments: [expect.objectContaining({ time: "21:40", kind: "comment", title: "Login fails on Firefox" })],
    });

    const unanswered = await send(path, { ...day, projectId: project.id }, cookie);
    expect(unanswered.status).toBe(422);
    expect(await unanswered.json()).toMatchObject({ fields: { duration: expect.any(String) } });

    const answered = await send(path, { ...day, projectId: project.id, duration: "0:40" }, cookie);
    expect(answered.status).toBe(201);
    expect(await answered.json()).toMatchObject({ note: "Login fails on Firefox", durationMinutes: 40, startsAt: null, source: "activity" });
    expect((await listed(cookie)).map(({ kind }) => kind)).not.toContain("moment_question");
  });

  it("lists an empty stretch between work on one project as a gap question, which becomes an ordinary hour or is ignored", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    calendar.connect(session.user.id, [calendarEvent({ title: "Workshop", startsAt: "2026-12-18T13:00:00Z", endsAt: "2026-12-18T14:30:00Z" })]);
    const { suggestions: events } = (await (await withActivity.request(suggestionsOfTheDay.replace("activity", "calendar"), { headers: { cookie } })).json()) as { suggestions: { eventId: string }[] };
    await send(`/v1/calendar-suggestions/${encodeURIComponent(events[0]!.eventId)}/approve`, { ...day, projectId: project.id }, cookie);
    const blockAt = async (start: string) => (await listed(cookie)).find((suggestion) => suggestion.start === start)!;
    await send(`/v1/activity-suggestions/${(await blockAt("09:15")).id}/approve`, { ...day, projectId: project.id }, cookie);
    await send(`/v1/activity-suggestions/${(await blockAt("12:05")).id}/approve`, { ...day, projectId: project.id }, cookie);

    const gaps = (await listed(cookie)).filter(({ kind }) => kind === "gap_question");

    expect(gaps).toEqual([
      expect.objectContaining({ start: "11:20", end: "12:05" }),
      {
        id: expect.any(String),
        kind: "gap_question",
        date: "2026-12-18",
        start: "12:55",
        end: "14:00",
        minutes: 65,
        startsAt: "2026-12-18T11:55:00.000Z",
        endsAt: "2026-12-18T13:00:00.000Z",
        projectId: project.id,
        taskId: null,
      },
    ]);
    const [morning, afternoon] = gaps.map(({ id }) => `/v1/activity-suggestions/${id}`);

    const approved = await send(`${afternoon}/approve`, { ...day, projectId: project.id }, cookie);
    expect(approved.status).toBe(201);
    expect(await approved.json()).toMatchObject({ durationMinutes: 65, startsAt: "2026-12-18T11:55:00.000Z", note: null, source: "api" });
    expect((await send(`${morning}/ignore`, day, cookie)).status).toBe(204);
    expect((await listed(cookie)).map(({ kind }) => kind)).not.toContain("gap_question");
  });

  it("suggests the project chosen for a repository again, and approves all of the day that have a project", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    calendar.connect(session.user.id, []);
    const [yesterday] = await listed(cookie);
    await send(`/v1/activity-suggestions/${yesterday!.id}/approve`, { ...day, projectId: project.id }, cookie);

    expect((await listed(cookie)).map(({ start, projectId }) => [start, projectId])).toEqual([
      ["09:15", project.id],
      ["12:05", null],
      ["15:50", project.id],
      [undefined, project.id],
    ]);
    const all = await send("/v1/suggestions/approve-all", day, cookie);

    expect(all.status).toBe(201);
    expect(((await all.json()) as { timeEntries: { source: string }[] }).timeEntries.map(({ source }) => source)).toEqual(["activity", "activity"]);
    expect((await listed(cookie)).map(({ kind, start }) => [kind, start])).toEqual([["block", "12:05"], ["moment_question", undefined]]);
  });

  it("approves nothing over an event that started long before the day", async () => {
    const { cookie, session } = await signUp();
    const project = await projectFor(cookie);
    const moments = ["2026-12-17T08:32:00Z", "2026-12-17T08:58:00Z", "2026-12-18T08:32:00Z", "2026-12-18T08:58:00Z", "2026-12-18T12:00:00Z", "2026-12-18T12:30:00Z"].map((at) => activityMoment({ at }));
    const on = createApi({ ...sharedDatabaseOptions, calendar, activity: { momentsOf: async () => ({ moments, unavailableSources: [] }) } });
    calendar.connect(session.user.id, []);
    const { suggestions } = (await (await on.request(suggestionsOfTheDay, { headers: { cookie } })).json()) as { suggestions: { id: string }[] };
    await send(`/v1/activity-suggestions/${suggestions[0]!.id}/approve`, { ...day, projectId: project.id }, cookie, on);
    calendar.connect(session.user.id, [calendarEvent({ title: "Migration", startsAt: "2026-12-17T16:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);

    const { timeEntries } = (await (await send("/v1/suggestions/approve-all", day, cookie, on)).json()) as { timeEntries: { startsAt: string }[] };

    expect(timeEntries.map(({ startsAt }) => startsAt)).toEqual(["2026-12-18T11:45:00.000Z"]);
  });

  it("marks a repository as never suggested, lists it and suggests it again", async () => {
    const { cookie, session } = await signUp();
    calendar.connect(session.user.id, []);
    const portal = { kind: "repository", id: "acme/portal", name: "acme/portal" };
    const neverSuggested = async () => (await withActivity.request("/v1/profile/never-suggested-places", { headers: { cookie } })).json();
    const [yesterday] = await listed(cookie);
    const path = `/v1/activity-suggestions/${yesterday!.id}/never-suggest`;

    const elsewhere = await send(path, { ...day, place: { kind: "repository", id: "acme/other" } }, cookie);
    expect(elsewhere.status).toBe(422);
    expect(await elsewhere.json()).toMatchObject({ fields: { place: expect.any(String) } });

    expect((await send(path, { ...day, place: { kind: portal.kind, id: portal.id } }, cookie)).status).toBe(204);
    expect((await listed(cookie)).map(({ start }) => start)).toEqual(["12:05"]);
    expect(await neverSuggested()).toEqual({ places: [portal] });

    const undone = await withActivity.request(`/v1/profile/never-suggested-places/repository/${encodeURIComponent(portal.id)}`, { method: "DELETE", headers: { cookie } });
    expect(undone.status).toBe(204);
    expect(await neverSuggested()).toEqual({ places: [] });
    expect(await listed(cookie)).toHaveLength(5);
  });

  it("finds the fake calendar's events on the same day as its own moments", async () => {
    const { cookie } = await signUp();
    const bothFake = createApi({ ...sharedDatabaseOptions, calendar: calendarFrom({ GOOGLE_CALENDAR: "fake" }), activity: activityFrom({ ACTIVITY_SOURCE: "fake" }) });

    const response = await bothFake.request(suggestionsOfTheDay, { headers: { cookie } });

    const { suggestions } = (await response.json()) as { suggestions: { kind: string; start?: string; end?: string }[] };
    expect(suggestions.map(timesOf)).toEqual(["13:05 to 13:45", "09:15 to 10:45", "12:05 to 12:55", "15:50 to 16:20", "moment_question"]);
  });

  it("names the source that cannot be reached, still lists the calendar suggestions, and says why a suggestion cannot be approved", async () => {
    const { cookie, session } = await signUp();
    calendar.connect(session.user.id, [calendarEvent({ title: "Weekly", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);
    const failing = createApi({ ...sharedDatabaseOptions, calendar, activity: combinedActivity([{ provider: "github", momentsOf: () => Promise.reject(new ActivityUnavailable()) }]) });

    const listing = await failing.request(suggestionsOfTheDay, { headers: { cookie } });
    expect(listing.status).toBe(200);
    expect(await listing.json()).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["github"] });

    const fromCalendar = await failing.request(suggestionsOfTheDay.replace("activity", "calendar"), { headers: { cookie } });
    expect(((await fromCalendar.json()) as { suggestions: object[] }).suggestions).toHaveLength(1);

    const refused = await send("/v1/activity-suggestions/any/ignore", day, cookie, failing);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: "Your activity could not be reached. Try again in a moment." });
  });

  it("says which fields are invalid", async () => {
    const { cookie } = await signUp();

    const response = await withActivity.request("/v1/activity-suggestions?date=tomorrow&timeZone=Nowhere", { headers: { cookie } });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { date: expect.any(String), timeZone: expect.any(String) } });
  });

  it("answers that nothing is connected without a source", async () => {
    const { cookie } = await signUp();
    const nothingConnected = { error: "Nothing is connected that Huygen can suggest hours from your activity with." };

    const responses = [
      await api.request(suggestionsOfTheDay, { headers: { cookie } }),
      await send("/v1/activity-suggestions/any/approve", { ...day, projectId: "any" }, cookie, api),
      await send("/v1/activity-suggestions/any/ignore", day, cookie, api),
      await send("/v1/activity-suggestions/any/never-suggest", { ...day, place: { kind: "repository", id: "any" } }, cookie, api),
      await send("/v1/suggestions/approve-all", day, cookie, api),
    ];

    for (const response of responses) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(nothingConnected);
    }
  });
});
