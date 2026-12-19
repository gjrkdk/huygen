import { CalendarAccessRefused, CalendarUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { googleCalendarReader } from "../src/google-calendar";

const base = "https://calendar.example/calendar/v3";
const range = { from: new Date("2026-12-10T23:00:00Z"), to: new Date("2026-12-18T23:00:00Z") };

interface Asked {
  url: URL;
  headers: Headers;
}

function googleAnswering(pages: unknown[] | (() => Response)) {
  const asked: Asked[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit) => {
    asked.push({ url: new URL(url), headers: new Headers(init.headers) });
    if (typeof pages === "function") return pages();
    return Response.json(pages[asked.length - 1]);
  }) as typeof fetch;
  return { read: googleCalendarReader(fetchImplementation, base), asked };
}

const self = { email: "robin@agency.example", self: true, responseStatus: "accepted" };

const recordedPage = {
  kind: "calendar#events",
  summary: "robin@agency.example",
  timeZone: "Europe/Amsterdam",
  items: [
    {
      kind: "calendar#event",
      id: "4bsl1a2b3c4d5e6f7g8h9i0j1k",
      status: "confirmed",
      summary: "Acme workshop",
      start: { dateTime: "2026-12-18T14:00:00+01:00", timeZone: "Europe/Amsterdam" },
      end: { dateTime: "2026-12-18T15:30:00+01:00", timeZone: "Europe/Amsterdam" },
      attendees: [self, { email: "ann@acme.example", responseStatus: "needsAction" }],
      eventType: "default",
    },
    {
      kind: "calendar#event",
      id: "7qk2s9u1standup_20261218T080000Z",
      status: "confirmed",
      summary: "Standup",
      recurringEventId: "7qk2s9u1standup",
      originalStartTime: { dateTime: "2026-12-18T09:00:00+01:00", timeZone: "Europe/Amsterdam" },
      start: { dateTime: "2026-12-18T09:00:00+01:00", timeZone: "Europe/Amsterdam" },
      end: { dateTime: "2026-12-18T09:15:00+01:00", timeZone: "Europe/Amsterdam" },
      eventType: "default",
    },
    {
      kind: "calendar#event",
      id: "3declined0call",
      status: "confirmed",
      summary: "Sales call",
      start: { dateTime: "2026-12-17T16:00:00+01:00" },
      end: { dateTime: "2026-12-17T16:30:00+01:00" },
      attendees: [{ ...self, responseStatus: "declined" }, { email: "lead@prospect.example", organizer: true, responseStatus: "accepted" }],
      eventType: "default",
    },
    {
      kind: "calendar#event",
      id: "5free0block",
      status: "confirmed",
      summary: "Gym",
      transparency: "transparent",
      start: { dateTime: "2026-12-16T07:00:00+01:00" },
      end: { dateTime: "2026-12-16T08:00:00+01:00" },
      eventType: "default",
    },
    {
      kind: "calendar#event",
      id: "6allday0holiday",
      status: "confirmed",
      summary: "Day off",
      start: { date: "2026-12-15" },
      end: { date: "2026-12-16" },
      eventType: "default",
    },
    {
      kind: "calendar#event",
      id: "8newyork0call",
      status: "confirmed",
      start: { dateTime: "2026-12-14T09:00:00-05:00", timeZone: "America/New_York" },
      end: { dateTime: "2026-12-14T10:00:00-05:00", timeZone: "America/New_York" },
      eventType: "default",
    },
  ],
};

describe("reading the Google calendar", () => {
  it("asks for the single events of the primary calendar in the range, with the access token", async () => {
    const { read, asked } = googleAnswering([{ items: [] }]);

    await read("an-access-token", range);

    const [{ url, headers }] = asked as [Asked];
    expect(url.origin + url.pathname).toBe(`${base}/calendars/primary/events`);
    expect(url.searchParams.get("timeMin")).toBe("2026-12-10T23:00:00.000Z");
    expect(url.searchParams.get("timeMax")).toBe("2026-12-18T23:00:00.000Z");
    expect(url.searchParams.get("singleEvents")).toBe("true");
    expect(url.searchParams.getAll("eventTypes")).toEqual(["default"]);
    expect(headers.get("authorization")).toBe("Bearer an-access-token");
  });

  it("reads events, recurring series, declined and free events, all day events and time zones", async () => {
    const { read } = googleAnswering([recordedPage]);

    const events = await read("an-access-token", range);

    expect(events).toEqual([
      {
        id: "4bsl1a2b3c4d5e6f7g8h9i0j1k",
        seriesId: null,
        title: "Acme workshop",
        allDay: false,
        startsAt: new Date("2026-12-18T13:00:00Z"),
        endsAt: new Date("2026-12-18T14:30:00Z"),
        declined: false,
        free: false,
      },
      expect.objectContaining({ id: "7qk2s9u1standup_20261218T080000Z", seriesId: "7qk2s9u1standup", startsAt: new Date("2026-12-18T08:00:00Z") }),
      expect.objectContaining({ id: "3declined0call", declined: true, free: false }),
      expect.objectContaining({ id: "5free0block", declined: false, free: true }),
      expect.objectContaining({ id: "6allday0holiday", allDay: true, startsAt: new Date("2026-12-15T00:00:00Z"), endsAt: new Date("2026-12-16T00:00:00Z") }),
      expect.objectContaining({ id: "8newyork0call", title: "", startsAt: new Date("2026-12-14T14:00:00Z"), endsAt: new Date("2026-12-14T15:00:00Z") }),
    ]);
  });

  it("follows the next pages and leaves out cancelled events", async () => {
    const { read, asked } = googleAnswering([
      { items: [recordedPage.items[0]], nextPageToken: "page-2" },
      { items: [{ id: "9cancelled", status: "cancelled" }, recordedPage.items[1]] },
    ]);

    const events = await read("an-access-token", range);

    expect(events.map(({ id }) => id)).toEqual(["4bsl1a2b3c4d5e6f7g8h9i0j1k", "7qk2s9u1standup_20261218T080000Z"]);
    expect(asked[1]!.url.searchParams.get("pageToken")).toBe("page-2");
  });

  it("reports a refused access token, so the calendar shows as disconnected", async () => {
    const { read } = googleAnswering(() =>
      Response.json({ error: { code: 401, message: "Request had invalid authentication credentials.", status: "UNAUTHENTICATED" } }, { status: 401 }),
    );

    await expect(read("an-expired-token", range)).rejects.toThrow(CalendarAccessRefused);
  });

  it("reports any other answer as unavailable", async () => {
    const { read } = googleAnswering(() => Response.json({ error: { code: 503, message: "The service is currently unavailable." } }, { status: 503 }));

    await expect(read("an-access-token", range)).rejects.toThrow(CalendarUnavailable);
  });
});
