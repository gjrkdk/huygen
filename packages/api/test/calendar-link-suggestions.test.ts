import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calendarEvent, fakeCalendar, keptCalendarLinks, type CalendarLinkReading } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { activityFrom, createApi } from "../src/index";
import { sharedDatabaseOptions, signUp } from "./api";
import { connect } from "./mcp-client";

const icloud = readFileSync(join(import.meta.dirname, "icloud-calendar.ics"), "utf8");
const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
const christmasWeek = { ...day, date: "2026-12-27" };
const noCalendar = "No calendar is connected. Connect your calendar from your profile.";

interface Suggestion {
  eventId: string;
  calendar: string;
  calendarName: string | null;
  title: string;
  date: string;
  start: string;
  end: string;
  projectId: string | null;
}

function event(uid: string, start: string, end: string, ...lines: string[]) {
  return ["BEGIN:VEVENT", `UID:${uid}`, `SUMMARY:${uid}`, `DTSTART:${start}`, `DTEND:${end}`, ...lines, "END:VEVENT"];
}

function feed(name: string, ...events: string[][]): CalendarLinkReading {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", `X-WR-CALNAME:${name}`, ...events.flat(), "END:VCALENDAR", ""];
  return { outcome: "calendar", text: lines.join("\r\n") };
}

const call = event("Client call", "20261218T130000Z", "20261218T140000Z");

const google = fakeCalendar();

async function user(readings: Record<string, CalendarLinkReading>) {
  const { cookie, session, email } = await signUp();
  const reads: string[] = [];
  const kept = keptCalendarLinks();
  const api = createApi({
    ...sharedDatabaseOptions,
    calendar: google,
    keptCalendarLinks: kept,
    activity: activityFrom({ ACTIVITY_SOURCE: "fake" }),
    readCalendarLink: async (address) => {
      const path = new URL(address).pathname.slice(1);
      reads.push(path);
      return readings[path]!;
    },
  });

  function send(method: string, path: string, body?: object) {
    return api.request(path, { method, headers: { cookie, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }

  async function add(path: string) {
    const response = await send("POST", "/v1/profile/calendar-links", { address: `https://calendar.example/${path}` });
    expect(response.status).toBe(201);
    return ((await response.json()) as { id: string }).id;
  }

  async function suggestions(of = day) {
    const response = await send("GET", `/v1/calendar-suggestions?${new URLSearchParams(of)}`);
    expect(response.status).toBe(200);
    return ((await response.json()) as { suggestions: Suggestion[] }).suggestions;
  }

  async function stoppedWorkingAt() {
    const { links } = (await (await send("GET", "/v1/profile/calendar-links")).json()) as { links: { stoppedWorkingAt: string | null }[] };
    return links.map((link) => link.stoppedWorkingAt);
  }

  async function project() {
    const client = (await (await send("POST", "/v1/clients", acme)).json()) as { id: string };
    const added = await send("POST", "/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
    return ((await added.json()) as { id: string }).id;
  }

  function decide(eventId: string, decision: "approve" | "ignore", body: object = day) {
    return send("POST", `/v1/calendar-suggestions/${encodeURIComponent(eventId)}/${decision}`, body);
  }

  return { api, kept, email, cookie, userId: session.user.id, readings, reads, send, add, suggestions, stoppedWorkingAt, project, decide };
}

function linesOf(suggestions: Suggestion[]) {
  return suggestions.map(({ date, start, end, title }) => `${date} ${start} to ${end} ${title}`);
}

describe("the suggestions from calendar links", () => {
  it("are the timed events of an iCloud calendar, with its name, each occurrence of a series on its own", async () => {
    const { add, suggestions, project, decide } = await user({ icloud: { outcome: "calendar", text: icloud } });
    await add("icloud");

    const listed = await suggestions(christmasWeek);

    expect(linesOf(listed).sort()).toEqual([
      "2026-12-23 15:00 to 16:00 Test dagelijks",
      "2026-12-23 15:00 to 16:00 Test gewoon",
      "2026-12-23 15:00 to 16:00 Test vers",
      "2026-12-24 15:00 to 16:00 Test dagelijks aangepast",
      "2026-12-26 15:00 to 16:00 Test dagelijks",
      "2026-12-27 15:00 to 16:00 Test dagelijks",
    ]);
    expect(new Set(listed.map(({ calendar }) => calendar))).toEqual(new Set(["link"]));
    const [name] = listed.map(({ calendarName }) => calendarName);
    expect(name).toBe(/X-WR-CALNAME:(.*)/.exec(icloud)![1]!.trim());

    const saturday = listed.find(({ date }) => date === "2026-12-26")!;
    expect((await decide(saturday.eventId, "ignore", christmasWeek)).status).toBe(204);
    const changed = listed.find(({ date }) => date === "2026-12-24")!;
    const projectId = await project();
    const approved = await decide(changed.eventId, "approve", { ...christmasWeek, projectId });
    expect(approved.status).toBe(201);
    expect(await approved.json()).toMatchObject({ note: "Test dagelijks aangepast", durationMinutes: 60, source: "calendar", sourceApp: null });

    const left = await suggestions(christmasWeek);
    expect(linesOf(left.filter(({ title }) => title === "Test dagelijks"))).toEqual(["2026-12-23 15:00 to 16:00 Test dagelijks", "2026-12-27 15:00 to 16:00 Test dagelijks"]);
    expect(left.filter(({ projectId: proposed }) => proposed === projectId).map(({ title }) => title)).toEqual(["Test dagelijks", "Test dagelijks"]);
  });

  it("leave out all day events, free events and events longer than 24 hours", async () => {
    const { add, suggestions } = await user({
      work: feed(
        "Work",
        call,
        ["BEGIN:VEVENT", "UID:Holiday", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261218", "DTEND;VALUE=DATE:20261219", "END:VEVENT"],
        event("Focus", "20261218T080000Z", "20261218T090000Z", "TRANSP:TRANSPARENT"),
        event("Conference", "20261216T080000Z", "20261217T090000Z"),
      ),
    });
    await add("work");

    expect((await suggestions()).map(({ title }) => title)).toEqual(["Client call"]);
  });

  it("come from all links and the connected calendar together, and an event in two links shows once", async () => {
    const { add, suggestions, userId } = await user({
      work: feed("Work", call),
      private: feed("Private", call, event("Dentist", "20261218T080000Z", "20261218T083000Z")),
    });
    await add("work");
    await add("private");
    google.connect(userId, [calendarEvent({ title: "Standup", startsAt: "2026-12-18T09:00:00Z", endsAt: "2026-12-18T09:15:00Z" })]);

    expect((await suggestions()).map(({ title, calendar, calendarName }) => ({ title, calendar, calendarName }))).toEqual([
      { title: "Dentist", calendar: "link", calendarName: "Private" },
      { title: "Standup", calendar: "google", calendarName: null },
      { title: "Client call", calendar: "link", calendarName: "Work" },
    ]);
  });

  it("are changed before approving and approved all at once like other events", async () => {
    const weekly = event("Weekly", "20261217T100000Z", "20261217T110000Z", "RRULE:FREQ=DAILY");
    const { add, suggestions, project, decide, send } = await user({ work: feed("Work", weekly) });
    await add("work");
    const projectId = await project();
    const [first] = await suggestions();

    const changed = await decide(first!.eventId, "approve", { ...day, projectId, start: "11:15", end: "11:45", note: "Short weekly" });
    expect(await changed.json()).toMatchObject({ note: "Short weekly", durationMinutes: 30, startsAt: "2026-12-17T10:15:00.000Z" });

    const all = await send("POST", "/v1/calendar-suggestions/approve-all", day);
    expect(await all.json()).toEqual({ timeEntries: [expect.objectContaining({ note: "Weekly", durationMinutes: 60, source: "calendar" })] });
    expect(await suggestions()).toEqual([]);
  });

  it("can be decided on when the id of the event has a slash, a percent sign or a question mark", async () => {
    const { add, suggestions, decide } = await user({ work: feed("Work", event("a/b%2Fc?d=e@example.com", "20261218T130000Z", "20261218T140000Z")) });
    await add("work");
    const [suggestion] = await suggestions();

    expect((await decide(suggestion!.eventId, "ignore")).status).toBe(204);
    expect(await suggestions()).toEqual([]);
  });

  it("are busy time for the suggestions from activity", async () => {
    const { add, send } = await user({ work: feed("Work", event("Repair together", "20261218T150000Z", "20261218T153000Z")) });
    const blocks = async () => {
      const response = await send("GET", `/v1/activity-suggestions?${new URLSearchParams(day)}`);
      const { suggestions } = (await response.json()) as { suggestions: { date: string; start?: string }[] };
      return suggestions.filter(({ date, start }) => date === day.date && start !== undefined).map(({ start }) => start);
    };
    expect(await blocks()).toEqual(["09:15", "12:05", "15:50"]);

    await add("work");

    expect(await blocks()).not.toContain("15:50");
  });

  it("are read once for the actions that follow, and again after the link is removed and added", async () => {
    const { add, suggestions, decide, send, reads, readings } = await user({ work: feed("Work", call) });
    const id = await add("work");
    reads.length = 0;

    const [suggestion] = await suggestions();
    await send("GET", `/v1/activity-suggestions?${new URLSearchParams(day)}`);
    await decide(suggestion!.eventId, "ignore");
    await suggestions();
    expect(reads).toEqual(["work"]);

    expect((await send("DELETE", `/v1/profile/calendar-links/${id}`)).status).toBe(204);
    const without = await send("GET", `/v1/calendar-suggestions?${new URLSearchParams(day)}`);
    expect(without.status).toBe(409);
    expect(await without.json()).toEqual({ error: noCalendar });

    readings.work = feed("Work", event("New call", "20261218T130000Z", "20261218T140000Z"));
    await add("work");
    expect((await suggestions()).map(({ title }) => title)).toEqual(["New call"]);
  });

  it("leave nothing in memory after the link is removed", async () => {
    const { add, suggestions, send, kept, userId } = await user({ work: feed("Work", call) });
    const id = await add("work");
    await suggestions();

    expect((await send("DELETE", `/v1/profile/calendar-links/${id}`)).status).toBe(204);

    const readAgain = feed("Read again");
    expect(await kept.readingOf({ id, userId }, async () => readAgain)).toBe(readAgain);
  });

  it("leave nothing in memory after the account is deleted", async () => {
    const { add, suggestions, send, kept, email, userId } = await user({ work: feed("Work", call) });
    const id = await add("work");
    await suggestions();

    expect((await send("DELETE", "/v1/account", { email })).status).toBe(204);

    const readAgain = feed("Read again");
    expect(await kept.readingOf({ id, userId }, async () => readAgain)).toBe(readAgain);
  });

  it("leave out an event whose id is too long to remember, and characters that no text has", async () => {
    const { add, suggestions, project, decide } = await user({
      work: feed("Work", event("a".repeat(5000), "20261218T080000Z", "20261218T083000Z"), event("Client\u0000 call", "20261218T130000Z", "20261218T140000Z")),
    });
    await add("work");

    const [suggestion, ...others] = await suggestions();

    expect(others).toEqual([]);
    expect(suggestion).toMatchObject({ title: "Client call" });
    expect((await decide(suggestion!.eventId, "approve", { ...day, projectId: await project() })).status).toBe(201);
  });

  it("are still given when the feed defines its time zone in a way nobody can read", async () => {
    const reading = feed("Work", call);
    const zone = ["X-WR-TIMEZONE:Office", "BEGIN:VTIMEZONE", "TZID:Office", "BEGIN:STANDARD", "DTSTART:20071104T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;UNTIL=zzz", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "END:STANDARD", "END:VTIMEZONE", "BEGIN:VEVENT"];
    const { add, suggestions } = await user({ work: { ...reading, text: reading.outcome === "calendar" ? reading.text.replace("BEGIN:VEVENT", zone.join("\r\n")) : "" } as CalendarLinkReading });
    await add("work");

    expect((await suggestions()).map(({ title }) => title)).toEqual(["Client call"]);
  });

  it("show an event that is free in one link and not in the other", async () => {
    const { add, suggestions } = await user({ private: feed("Private", [...call.slice(0, -1), "TRANSP:TRANSPARENT", "END:VEVENT"]), work: feed("Work", call) });
    await add("private");
    await add("work");

    expect((await suggestions()).map(({ calendarName }) => calendarName)).toEqual(["Work"]);
  });

  it("carry the new name after the calendar was renamed, as the profile does", async () => {
    const { add, suggestions, send, readings } = await user({ work: feed("Work", call) });
    await add("work");
    readings.work = feed("Clients", call);

    expect((await suggestions()).map(({ calendarName }) => calendarName)).toEqual(["Clients"]);
    expect(await (await send("GET", "/v1/profile/calendar-links")).json()).toMatchObject({ links: [{ name: "Clients" }] });
  });

  it("are none for a link that stopped working, which leaves the other calendars and is read again the next time", async () => {
    const { add, suggestions, readings } = await user({ work: feed("Work", call), private: feed("Private", event("Dentist", "20261218T080000Z", "20261218T083000Z")) });
    await add("work");
    readings.work = { outcome: "stopped_working" };
    expect(await suggestions()).toEqual([]);

    await add("private");
    expect((await suggestions()).map(({ title }) => title)).toEqual(["Dentist"]);

    readings.work = feed("Work", call);
    expect((await suggestions()).map(({ title }) => title)).toEqual(["Dentist", "Client call"]);
  });

  it("are an empty list when the only calendar is a link that stopped working, and the links say since when until it works again", async () => {
    const { add, suggestions, stoppedWorkingAt, readings } = await user({ work: feed("Work", call) });
    await add("work");
    const before = Date.now();
    readings.work = { outcome: "stopped_working" };

    expect(await suggestions()).toEqual([]);

    const [since] = await stoppedWorkingAt();
    expect(since).toBe(new Date(since!).toISOString());
    expect(Date.parse(since!)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(since!)).toBeLessThanOrEqual(Date.now());
    await suggestions();
    expect(await stoppedWorkingAt()).toEqual([since]);

    readings.work = feed("Work", call);
    expect(await suggestions()).toHaveLength(1);
    expect(await stoppedWorkingAt()).toEqual([null]);
  });

  it.each<[string, CalendarLinkReading]>([
    ["cannot be reached", { outcome: "unreachable", reason: "failed" }],
    ["gives something else than a calendar", { outcome: "refused", reason: "not_a_calendar" }],
    ["gives a calendar that cannot be parsed", { outcome: "calendar", text: "BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR" }],
  ])("answer as another calendar that cannot be reached when a link %s, and work again the next time", async (_problem, reading) => {
    const { add, suggestions, send, readings, userId } = await user({ work: feed("Work", call) });
    await add("work");
    google.connect(userId, []);
    readings.work = reading;

    const response = await send("GET", `/v1/calendar-suggestions?${new URLSearchParams(day)}`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Your calendar could not be reached. Try again in a moment." });

    readings.work = feed("Work", call);
    expect(await suggestions()).toHaveLength(1);
  });

  it("stay with their user", async () => {
    const [ada, grace] = [await user({ work: feed("Work", call) }), await user({})];
    await ada.add("work");

    expect((await grace.send("GET", `/v1/calendar-suggestions?${new URLSearchParams(day)}`)).status).toBe(409);
  });
});

describe("the suggestions from calendar links over MCP", () => {
  it("are listed with the name of the calendar and without its address, approved and ignored", async () => {
    const { add, api, cookie, project } = await user({ "secret-token": feed("Work", call, event("Dentist", "20261218T080000Z", "20261218T083000Z")) });
    await add("secret-token");
    const projectId = await project();
    const { client } = await connect(cookie, "full", api);

    const listed = await client.callTool({ name: "list_calendar_suggestions", arguments: day });
    expect(listed.structuredContent).toMatchObject({
      suggestions: [
        { eventId: "Dentist", calendar: "link", calendarName: "Work" },
        { eventId: "Client call", calendar: "link", calendarName: "Work" },
      ],
    });
    expect(listed.content).toEqual([
      {
        type: "text",
        text: "2 calendar suggestions from 11 Dec 2026 to 18 Dec 2026:\n18 Dec 2026, 09:00 to 09:30, Dentist (calendar link Work, event Dentist)\n18 Dec 2026, 14:00 to 15:00, Client call (calendar link Work, event Client call)",
      },
    ]);
    expect(JSON.stringify(listed)).not.toMatch(/secret-token|calendar\.example/);

    const approved = await client.callTool({ name: "approve_calendar_suggestion", arguments: { ...day, eventId: "Client call", projectId } });
    expect(approved.structuredContent).toMatchObject({ note: "Client call", durationMinutes: 60, source: "calendar" });
    const ignored = await client.callTool({ name: "ignore_calendar_suggestion", arguments: { ...day, eventId: "Dentist" } });
    expect(ignored.isError).toBeFalsy();
    expect((await client.callTool({ name: "list_calendar_suggestions", arguments: day })).structuredContent).toEqual({ suggestions: [] });
    await client.close();
  });

  it("need a calendar link or a connected calendar, as the descriptions of the tools say", async () => {
    const { api, cookie } = await user({});
    const { client } = await connect(cookie, "full", api);

    expect(await client.callTool({ name: "list_calendar_suggestions", arguments: day })).toMatchObject({ isError: true, content: [{ type: "text", text: noCalendar }] });
    const { tools } = await client.listTools();
    const mentioning = tools.filter(({ description }) => description?.includes("A calendar link the user added on their profile counts as a connected calendar."));
    expect(mentioning.map(({ name }) => name).sort()).toEqual(["approve_calendar_suggestion", "ignore_calendar_suggestion", "list_calendar_suggestions"]);
    await client.close();
  });
});
