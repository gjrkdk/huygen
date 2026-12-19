import { CalendarAccessRefused, CalendarUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { microsoftCalendarReader } from "../src/microsoft-calendar";

const base = "https://graph.example/v1.0";
const range = { from: new Date("2026-12-10T23:00:00Z"), to: new Date("2026-12-18T23:00:00Z") };

interface Asked {
  url: URL;
  headers: Headers;
}

function graphAnswering(pages: unknown[] | (() => Response)) {
  const asked: Asked[] = [];
  const fetchImplementation = (async (url: string, init: RequestInit) => {
    asked.push({ url: new URL(url), headers: new Headers(init.headers) });
    if (typeof pages === "function") return pages();
    return Response.json(pages[asked.length - 1]);
  }) as typeof fetch;
  return { read: microsoftCalendarReader(fetchImplementation, base), asked };
}

const accepted = { response: "accepted", time: "2026-12-01T10:12:00Z" };

const recordedPage = {
  "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users('robin%40agency.example')/calendarView(id,subject,isAllDay,isCancelled,showAs,responseStatus,seriesMasterId,type,start,end)",
  value: [
    {
      "@odata.etag": 'W/"DwAAABYAAAAiIsqMbYjsT5e/T7KzowPTAAAYbwlQ"',
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RQAA",
      subject: "Acme workshop",
      isAllDay: false,
      isCancelled: false,
      showAs: "busy",
      type: "singleInstance",
      seriesMasterId: null,
      responseStatus: { response: "organizer", time: "0001-01-01T00:00:00Z" },
      start: { dateTime: "2026-12-18T13:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-18T14:30:00.0000000", timeZone: "UTC" },
    },
    {
      "@odata.etag": 'W/"DwAAABYAAAAiIsqMbYjsT5e/T7KzowPTAAAYbwlR"',
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RgAAEg==",
      subject: "Standup",
      isAllDay: false,
      isCancelled: false,
      showAs: "busy",
      type: "occurrence",
      seriesMasterId: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RgAA",
      responseStatus: accepted,
      start: { dateTime: "2026-12-18T08:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-18T08:15:00.0000000", timeZone: "UTC" },
    },
    {
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RwAA",
      subject: "Sales call",
      isAllDay: false,
      isCancelled: false,
      showAs: "free",
      type: "singleInstance",
      seriesMasterId: null,
      responseStatus: { response: "declined", time: "2026-12-16T09:00:00Z" },
      start: { dateTime: "2026-12-17T15:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-17T15:30:00.0000000", timeZone: "UTC" },
    },
    {
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72SAAA",
      subject: "Gym",
      isAllDay: false,
      isCancelled: false,
      showAs: "free",
      type: "singleInstance",
      seriesMasterId: null,
      responseStatus: { response: "organizer", time: "0001-01-01T00:00:00Z" },
      start: { dateTime: "2026-12-16T06:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-16T07:00:00.0000000", timeZone: "UTC" },
    },
    {
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72SQAA",
      subject: "Day off",
      isAllDay: true,
      isCancelled: false,
      showAs: "oof",
      type: "singleInstance",
      seriesMasterId: null,
      responseStatus: { response: "organizer", time: "0001-01-01T00:00:00Z" },
      start: { dateTime: "2026-12-15T00:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-16T00:00:00.0000000", timeZone: "UTC" },
    },
    {
      id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72SgAA",
      subject: "",
      isAllDay: false,
      isCancelled: false,
      showAs: "tentative",
      type: "singleInstance",
      seriesMasterId: null,
      responseStatus: { response: "tentativelyAccepted", time: "2026-12-10T12:00:00Z" },
      start: { dateTime: "2026-12-14T14:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-12-14T15:00:00.0000000", timeZone: "UTC" },
    },
  ],
};

describe("reading the Microsoft calendar", () => {
  it("asks for the calendar view of the default calendar in the range, in UTC with immutable ids, with the access token", async () => {
    const { read, asked } = graphAnswering([{ value: [] }]);

    await read("an-access-token", range);

    const [{ url, headers }] = asked as [Asked];
    expect(url.origin + url.pathname).toBe(`${base}/me/calendarView`);
    expect(url.searchParams.get("startDateTime")).toBe("2026-12-10T23:00:00.000Z");
    expect(url.searchParams.get("endDateTime")).toBe("2026-12-18T23:00:00.000Z");
    expect(headers.get("authorization")).toBe("Bearer an-access-token");
    expect(headers.get("prefer")).toContain('outlook.timezone="UTC"');
    expect(headers.get("prefer")).toContain('IdType="ImmutableId"');
  });

  it("reads events, recurring series, declined and free events, all day events and time zones", async () => {
    const { read } = graphAnswering([recordedPage]);

    const events = await read("an-access-token", range);

    expect(events).toEqual([
      {
        id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RQAA",
        seriesId: null,
        title: "Acme workshop",
        allDay: false,
        startsAt: new Date("2026-12-18T13:00:00Z"),
        endsAt: new Date("2026-12-18T14:30:00Z"),
        declined: false,
        free: false,
      },
      expect.objectContaining({
        id: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RgAAEg==",
        seriesId: "AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0AIiLKjG2I7E-Xvk_ys6MD0wAAGG72RgAA",
        startsAt: new Date("2026-12-18T08:00:00Z"),
      }),
      expect.objectContaining({ title: "Sales call", declined: true }),
      expect.objectContaining({ title: "Gym", declined: false, free: true }),
      expect.objectContaining({ title: "Day off", allDay: true, free: false }),
      expect.objectContaining({ title: "", startsAt: new Date("2026-12-14T14:00:00Z"), endsAt: new Date("2026-12-14T15:00:00Z"), free: false }),
    ]);
  });

  it("reads times in another time zone than UTC", async () => {
    const { read } = graphAnswering([
      {
        value: [
          {
            ...recordedPage.value[0],
            start: { dateTime: "2026-12-14T09:00:00.0000000+01:00", timeZone: "W. Europe Standard Time" },
            end: { dateTime: "2026-12-14T10:00:00.0000000+01:00", timeZone: "W. Europe Standard Time" },
          },
        ],
      },
    ]);

    const [event] = await read("an-access-token", range);

    expect(event).toMatchObject({ startsAt: new Date("2026-12-14T08:00:00Z"), endsAt: new Date("2026-12-14T09:00:00Z") });
  });

  it("follows the next pages and leaves out cancelled events", async () => {
    const nextLink = `${base}/me/calendarView?startDateTime=2026-12-10T23%3A00%3A00.000Z&endDateTime=2026-12-18T23%3A00%3A00.000Z&%24skip=1`;
    const { read, asked } = graphAnswering([
      { value: [recordedPage.value[0]], "@odata.nextLink": nextLink },
      { value: [{ ...recordedPage.value[2], isCancelled: true }, recordedPage.value[1]] },
    ]);

    const events = await read("an-access-token", range);

    expect(events.map(({ title }) => title)).toEqual(["Acme workshop", "Standup"]);
    expect(asked[1]!.url.toString()).toBe(nextLink);
    expect(asked[1]!.headers.get("authorization")).toBe("Bearer an-access-token");
  });

  it("reports a refused access token, so the calendar shows as disconnected", async () => {
    const { read } = graphAnswering(() =>
      Response.json(
        { error: { code: "InvalidAuthenticationToken", message: "Lifetime validation failed, the token is expired." } },
        { status: 401 },
      ),
    );

    await expect(read("an-expired-token", range)).rejects.toThrow(CalendarAccessRefused);
  });

  it("reports any other answer as unavailable", async () => {
    const { read } = graphAnswering(() =>
      Response.json({ error: { code: "ApplicationThrottled", message: "Application is over its MailboxConcurrency limit." } }, { status: 429 }),
    );

    await expect(read("an-access-token", range)).rejects.toThrow(CalendarUnavailable);
  });
});
