import { readFileSync } from "node:fs";
import { CalendarUnavailable, NotACalendar } from "@huygen/domain";
import { describe, expect, it, vi } from "vitest";
import { calendarNameIn, readCalendarFeed } from "../src/calendar-feed";

const icloudFeed = readFileSync(new URL("./icloud-calendar.ics", import.meta.url), "utf8");
const icloudZone = icloudFeed.slice(icloudFeed.indexOf("BEGIN:VTIMEZONE"), icloudFeed.indexOf("END:VCALENDAR")).trimEnd().split("\r\n");
const week = { from: new Date("2026-12-19T23:00:00Z"), to: new Date("2026-12-27T23:00:00Z") };

function listed(text: string, range = week) {
  return readCalendarFeed(text, range)
    .events.map(({ title, startsAt, endsAt, allDay }) => [startsAt.toISOString(), endsAt.toISOString(), title, ...(allDay ? ["all day"] : [])].join(" "))
    .sort();
}

describe("the iCloud calendar of the worked example", () => {
  it("gives the six events of the week and the all day event", () => {
    expect(listed(icloudFeed)).toEqual([
      "2026-12-23T00:00:00.000Z 2026-12-24T00:00:00.000Z Test hele dag all day",
      "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test dagelijks",
      "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test gewoon",
      "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test vers",
      "2026-12-24T14:00:00.000Z 2026-12-24T15:00:00.000Z Test dagelijks aangepast",
      "2026-12-26T14:00:00.000Z 2026-12-26T15:00:00.000Z Test dagelijks",
      "2026-12-27T14:00:00.000Z 2026-12-27T15:00:00.000Z Test dagelijks",
    ]);
  });
});

function feed(events: string[][], calendarLines: string[] = []) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Example//Calendar//EN",
    ...calendarLines,
    ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

const standup = ["UID:standup@example", "SUMMARY:Standup", "DTSTART:20261221T090000Z", "DTEND:20261221T091500Z"];

const newYorkUnderAnotherName = [
  "BEGIN:VTIMEZONE",
  "TZID:Office",
  "BEGIN:STANDARD",
  "DTSTART:20071104T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:20070311T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

function startsOf(text: string, range = week) {
  return readCalendarFeed(text, range)
    .events.map(({ startsAt }) => startsAt.toISOString())
    .sort();
}

function dayRange(from: string, to: string) {
  return { from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T00:00:00Z`) };
}

describe("the ids of events", () => {
  it("are the UID for a single event, without a series", () => {
    expect(readCalendarFeed(feed([standup]), week).events).toEqual([
      {
        id: "standup@example",
        seriesId: null,
        title: "Standup",
        allDay: false,
        startsAt: new Date("2026-12-21T09:00:00Z"),
        endsAt: new Date("2026-12-21T09:15:00Z"),
        declined: false,
        free: false,
      },
    ]);
  });

  it("differ per occurrence of one series, also for an occurrence changed by itself", () => {
    const series = readCalendarFeed(icloudFeed, week).events.filter(({ seriesId }) => seriesId === "6c2df40c-4d34-480c-9dbf-4b3b4c400cce");
    expect(series).toHaveLength(4);
    expect(new Set(series.map(({ id }) => id)).size).toBe(4);
    expect(series.every(({ id }) => id.startsWith("6c2df40c-4d34-480c-9dbf-4b3b4c400cce"))).toBe(true);
  });

  it("stay the same when an occurrence is moved", () => {
    const moved = ["UID:standup@example", "SUMMARY:Standup", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20261223T130000Z", "DTEND:20261223T131500Z"];
    const tuesday = dayRange("2026-12-22", "2026-12-23");
    const before = readCalendarFeed(feed([[...standup, "RRULE:FREQ=DAILY"]]), tuesday).events;
    const after = readCalendarFeed(feed([[...standup, "RRULE:FREQ=DAILY"], moved]), week).events;
    expect(after.find(({ startsAt }) => startsAt.toISOString() === "2026-12-23T13:00:00.000Z")!.id).toBe(before[0]!.id);
  });
});

describe("a series", () => {
  it("gives the occurrences inside the range only", () => {
    expect(startsOf(feed([[...standup, "RRULE:FREQ=DAILY"]]), dayRange("2026-12-23", "2026-12-25"))).toEqual(["2026-12-23T09:00:00.000Z", "2026-12-24T09:00:00.000Z"]);
  });

  it("repeats every second month on the same day, also on a day some months lack", () => {
    const fifteenth = ["UID:a", "DTSTART:20160115T090000Z", "DURATION:PT1H", "RRULE:FREQ=MONTHLY;INTERVAL=2"];
    const last = ["UID:b", "DTSTART:20160131T100000Z", "DURATION:PT1H", "RRULE:FREQ=MONTHLY"];
    expect(startsOf(feed([fifteenth, last]), dayRange("2026-08-20", "2026-12-20"))).toEqual([
      "2026-08-31T10:00:00.000Z",
      "2026-09-15T09:00:00.000Z",
      "2026-10-31T10:00:00.000Z",
      "2026-11-15T09:00:00.000Z",
    ]);
  });

  it("skips the years without 29 February", () => {
    const leapDay = ["UID:a", "DTSTART:20240229T090000Z", "DURATION:PT1H", "RRULE:FREQ=YEARLY"];
    const leapDayWithMonth = ["UID:b", "DTSTART:20240229T100000Z", "DURATION:PT1H", "RRULE:FREQ=YEARLY;BYMONTH=2"];
    const both = feed([leapDay, leapDayWithMonth]);
    expect(startsOf(both, dayRange("2027-02-20", "2027-03-12"))).toEqual([]);
    expect(startsOf(both, dayRange("2028-02-20", "2028-03-12"))).toEqual(["2028-02-29T09:00:00.000Z", "2028-02-29T10:00:00.000Z"]);
  });

  it("skips the months without the days it names, and does not count them", () => {
    const thirtyFirst = ["UID:a", "DTSTART:20260131T090000Z", "DURATION:PT1H", "RRULE:FREQ=YEARLY;BYMONTH=1,2,3;BYMONTHDAY=31"];
    expect(startsOf(feed([thirtyFirst]), dayRange("2027-01-01", "2027-12-31"))).toEqual(["2027-01-31T09:00:00.000Z", "2027-03-31T09:00:00.000Z"]);
    const threeTimes = [...thirtyFirst.slice(0, 3), `${thirtyFirst[3]};COUNT=3`];
    expect(startsOf(feed([threeTimes]), dayRange("2026-01-01", "2028-01-01"))).toEqual([
      "2026-01-31T09:00:00.000Z",
      "2026-03-31T09:00:00.000Z",
      "2027-01-31T09:00:00.000Z",
    ]);
  });

  it("repeats every year on the last day of a month", () => {
    const lastOfFebruary = ["UID:a", "DTSTART:20240229T090000Z", "DURATION:PT1H", "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1"];
    expect(startsOf(feed([lastOfFebruary]), dayRange("2027-01-01", "2028-12-31"))).toEqual(["2027-02-28T09:00:00.000Z", "2028-02-29T09:00:00.000Z"]);
  });

  it.each([
    ["every second year on the last day of two months", "20240315", "FREQ=YEARLY;INTERVAL=2;BYMONTH=2,3;BYMONTHDAY=-1", ["2026-02-28", "2026-03-31", "2028-02-29", "2028-03-31"]],
    ["every month on a fourth and a fifth weekday, also when the last month has no fifth", "20260101", "FREQ=MONTHLY;BYDAY=4WE,5MO", ["2026-12-23"], "2026-12-20", "2026-12-28"],
    ["every third month, in the months it names only", "20240515", "FREQ=MONTHLY;INTERVAL=3;BYMONTH=2,3", ["2026-02-15", "2027-02-15", "2028-02-15"]],
    ["every day that is the last of February", "20240105", "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=-1", ["2026-02-28", "2027-02-28", "2028-02-29"]],
    ["a number of times from a start that is none of them", "20240229", "FREQ=YEARLY;BYMONTH=2,3;BYMONTHDAY=31;COUNT=5", ["2026-03-31", "2027-03-31", "2028-03-31"]],
    ["a number of times, without counting the weeks outside its months", "20190418", "FREQ=WEEKLY;BYMONTH=8,12;COUNT=59", ["2025-08-07", "2025-08-14", "2025-08-21", "2025-08-28", "2025-12-04"], "2025-01-01"],
    ["every year on the day of its start only", "20190630", "FREQ=YEARLY", ["2024-06-30"], "2024-03-01", "2024-07-01"],
  ])("repeats %s", (_, start, rule, days, from = "2026-01-01", to = "2029-01-01") => {
    const series = ["UID:a", `DTSTART:${start}T090000Z`, "DURATION:PT1H", `RRULE:${rule}`];
    expect(startsOf(feed([series]), dayRange(from, to))).toEqual(days.map((day) => `${day}T09:00:00.000Z`));
  });

  it("stops after its last date", () => {
    expect(startsOf(feed([[...standup, "RRULE:FREQ=DAILY;UNTIL=20261222T090000Z"]]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-22T09:00:00.000Z"]);
    expect(startsOf(feed([[...standup, "RRULE:FREQ=DAILY;UNTIL=20261222"]]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-22T09:00:00.000Z"]);
  });

  it("stops after its number of occurrences, counted from its start", () => {
    const longRunning = ["UID:a", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "RRULE:FREQ=DAILY;COUNT=21"];
    expect(startsOf(feed([longRunning]))).toEqual(["2026-12-20T09:00:00.000Z", "2026-12-21T09:00:00.000Z"]);
  });

  it("keeps its interval and its weekdays when it started long ago", () => {
    const everyOtherWeek = ["UID:a", "DTSTART:20240101T090000Z", "DTEND:20240101T100000Z", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"];
    expect(startsOf(feed([everyOtherWeek]), dayRange("2026-12-01", "2027-01-01"))).toEqual([
      "2026-12-02T09:00:00.000Z",
      "2026-12-14T09:00:00.000Z",
      "2026-12-16T09:00:00.000Z",
      "2026-12-28T09:00:00.000Z",
      "2026-12-30T09:00:00.000Z",
    ]);
  });

  it("repeats every month on the same weekday", () => {
    const lastFriday = ["UID:a", "DTSTART:20260130T090000Z", "DTEND:20260130T100000Z", "RRULE:FREQ=MONTHLY;BYDAY=-1FR"];
    expect(startsOf(feed([lastFriday]))).toEqual(["2026-12-25T09:00:00.000Z"]);
  });

  it("gives each occurrence that started before the range and runs into it", () => {
    const fiveDays = ["UID:a", "DTSTART:20200106T120000Z", "DTEND:20200111T120000Z", "RRULE:FREQ=DAILY"];
    expect(startsOf(feed([fiveDays]), dayRange("2026-12-25", "2026-12-26"))).toEqual([
      "2026-12-20T12:00:00.000Z",
      "2026-12-21T12:00:00.000Z",
      "2026-12-22T12:00:00.000Z",
      "2026-12-23T12:00:00.000Z",
      "2026-12-24T12:00:00.000Z",
      "2026-12-25T12:00:00.000Z",
    ]);
  });

  it("leaves out each removed occurrence, however the removals are written", () => {
    const removed = ["EXDATE:20261222T090000Z,20261222T090000Z", "EXDATE:20261223T090000Z", "EXDATE;VALUE=DATE:20261224", "EXDATE;TZID=Europe/Amsterdam:20261225T100000"];
    expect(startsOf(feed([[...standup, "RRULE:FREQ=DAILY", ...removed]]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-26T09:00:00.000Z", "2026-12-27T09:00:00.000Z"]);
  });

  it("gives its extra dates as well, each once", () => {
    expect(startsOf(feed([[...standup, "RDATE:20261221T090000Z,20261223T110000Z"]]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-23T11:00:00.000Z"]);
  });

  it("gives an extra date its own end when it has one", () => {
    const periods = "RDATE;VALUE=PERIOD:20261222T090000Z/20261222T110000Z,20261223T090000Z/PT3H";
    expect(listed(feed([[...standup, periods]]))).toEqual([
      "2026-12-21T09:00:00.000Z 2026-12-21T09:15:00.000Z Standup",
      "2026-12-22T09:00:00.000Z 2026-12-22T11:00:00.000Z Standup",
      "2026-12-23T09:00:00.000Z 2026-12-23T12:00:00.000Z Standup",
    ]);
  });

  it("leaves out an extra date that takes no time or ends before it starts", () => {
    const periods = "RDATE;VALUE=PERIOD:20261222T090000Z/PT0S,20261223T090000Z/20261223T080000Z,20261224T090000Z/PT1H";
    expect(startsOf(feed([[...standup, periods]]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-24T09:00:00.000Z"]);
  });

  const weekly = ["UID:weekly", "SUMMARY:Weekly", "DTSTART:20261201T090000Z", "DTEND:20261201T100000Z", "RRULE:FREQ=WEEKLY"];

  it("gives an occurrence that was moved into the range", () => {
    const moved = ["UID:weekly", "SUMMARY:Weekly, later", "RECURRENCE-ID:20261215T090000Z", "DTSTART:20261221T140000Z", "DTEND:20261221T143000Z"];
    expect(listed(feed([weekly, moved]))).toEqual([
      "2026-12-21T14:00:00.000Z 2026-12-21T14:30:00.000Z Weekly, later",
      "2026-12-22T09:00:00.000Z 2026-12-22T10:00:00.000Z Weekly",
    ]);
  });

  it("does not give an occurrence that was moved out of the range", () => {
    const moved = ["UID:weekly", "SUMMARY:Weekly", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20270104T090000Z", "DTEND:20270104T100000Z"];
    expect(listed(feed([weekly, moved]))).toEqual([]);
  });

  it("does not give an occurrence that was cancelled by itself", () => {
    const cancelled = ["UID:weekly", "RECURRENCE-ID:20261222T090000Z", "DTSTART:20261222T090000Z", "DTEND:20261222T100000Z", "STATUS:CANCELLED"];
    expect(listed(feed([weekly, cancelled]))).toEqual([]);
  });
});

describe("the time zone of an event", () => {
  const at9 = (start: string) => ["UID:a", "SUMMARY:A", start, "DURATION:PT1H"];

  it("follows daylight saving time through a series", () => {
    const thursdays = ["UID:a", "DTSTART;TZID=Europe/Amsterdam:20270107T150000", "DTEND;TZID=Europe/Amsterdam:20270107T160000", "RRULE:FREQ=WEEKLY"];
    const aroundTheChange = dayRange("2027-03-22", "2027-04-04");
    const expected = ["2027-03-25T14:00:00.000Z", "2027-04-01T13:00:00.000Z"];
    expect(startsOf(feed([thursdays], icloudZone), aroundTheChange)).toEqual(expected);
    expect(startsOf(feed([thursdays]), aroundTheChange)).toEqual(expected);
  });

  it("is the definition in the feed", () => {
    expect(startsOf(feed([at9("DTSTART;TZID=Office:20261221T090000")], newYorkUnderAnotherName))).toEqual(["2026-12-21T14:00:00.000Z"]);
  });

  it("is the definition in the feed when that names a Sunday by its position", () => {
    const byPosition = newYorkUnderAnotherName.map((line) => line.replace("BYDAY=1SU", "BYDAY=SU;BYSETPOS=1").replace("BYDAY=2SU", "BYDAY=SU;BYSETPOS=2"));
    expect(startsOf(feed([at9("DTSTART;TZID=Office:20261221T090000")], byPosition))).toEqual(["2026-12-21T14:00:00.000Z"]);
  });

  it("is the zone with that name when the feed defines none", () => {
    expect(startsOf(feed([at9("DTSTART;TZID=America/New_York:20261221T090000")]))).toEqual(["2026-12-21T14:00:00.000Z"]);
  });

  it("is the zone with that name when the definition in the feed is empty", () => {
    const empty = ["BEGIN:VTIMEZONE", "TZID:America/New_York", "END:VTIMEZONE"];
    expect(startsOf(feed([at9("DTSTART;TZID=America/New_York:20261221T090000")], empty))).toEqual(["2026-12-21T14:00:00.000Z"]);
  });

  it("is UTC for a time in UTC, also when the feed has a zone", () => {
    expect(startsOf(feed([at9("DTSTART:20261221T090000Z")], ["X-WR-TIMEZONE:America/New_York"]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it("is the zone of the feed for a time without one, and otherwise UTC", () => {
    expect(startsOf(feed([at9("DTSTART:20261221T090000")], ["X-WR-TIMEZONE:America/New_York"]))).toEqual(["2026-12-21T14:00:00.000Z"]);
    expect(startsOf(feed([at9("DTSTART:20261221T090000")]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it("is the zone of the feed for a name nobody knows, and otherwise UTC", () => {
    const elsewhere = at9("DTSTART;TZID=Somewhere:20261221T090000");
    expect(startsOf(feed([elsewhere], ["X-WR-TIMEZONE:America/New_York"]))).toEqual(["2026-12-21T14:00:00.000Z"]);
    expect(startsOf(feed([elsewhere]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it("applies to the last date of a series without a zone", () => {
    const series = [...at9("DTSTART:20261221T090000"), "RRULE:FREQ=DAILY;UNTIL=20261222T090000"];
    expect(startsOf(feed([series], ["X-WR-TIMEZONE:America/New_York"]))).toEqual(["2026-12-21T14:00:00.000Z", "2026-12-22T14:00:00.000Z"]);
  });
});

describe("what an event says about itself", () => {
  it("makes an event with dates only an all day event, also without an end", () => {
    expect(listed(feed([["UID:a", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261225"]]))).toEqual(["2026-12-25T00:00:00.000Z 2026-12-26T00:00:00.000Z Holiday all day"]);
  });

  it("leaves out a cancelled event", () => {
    expect(listed(feed([[...standup, "STATUS:CANCELLED"]]))).toEqual([]);
  });

  it("makes a transparent event free", () => {
    expect(readCalendarFeed(feed([[...standup, "TRANSP:TRANSPARENT"]]), week).events.map(({ free }) => free)).toEqual([true]);
  });

  it("never makes an event declined", () => {
    const declined = "ATTENDEE;PARTSTAT=DECLINED:mailto:ann@example.com";
    expect(readCalendarFeed(feed([[...standup, declined]]), week).events.map((event) => event.declined)).toEqual([false]);
  });

  it("leaves out an event that takes no time", () => {
    const reminder = ["UID:a", "DTSTART:20261221T090000Z"];
    expect(listed(feed([reminder, [...reminder, "DTEND:20261221T090000Z"]]))).toEqual([]);
  });
});

describe("an event Huygen cannot read", () => {
  it.each([
    ["without a start", ["UID:a", "SUMMARY:A"]],
    ["with a start that is no time", ["UID:a", "DTSTART:TBD", "DURATION:PT1H"]],
    ["with a duration that is none", ["UID:a", "DTSTART:20261221T090000Z", "DURATION:LONG"]],
    ["with a duration of ages", ["UID:a", "DTSTART:20261221T100000Z", "DURATION:P9999999999999W"]],
    ["with a negative duration of ages", ["UID:a", "DTSTART:20261221T100000Z", "DURATION:-P9999999999999W"]],
    ["with an extra date that takes ages", ["UID:a", "DTSTART:20261221T100000Z", "DURATION:PT1H", "RDATE;VALUE=PERIOD:20261222T100000Z/P9999999999999W"]],
    ["without a UID", standup.slice(1)],
    ["with a UID that is too long to remember", [`UID:${"a".repeat(501)}`, ...standup.slice(1)]],
  ])("is left out: %s", (_, unreadable) => {
    expect(startsOf(feed([unreadable, standup]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });
});

describe("an event with a line that cannot be read", () => {
  it.each([
    ["Test gewoon", "SUMMARY:Test gewoon", "SUMMARY:Test gewoon\r\nRRULE:FREQ=FOO"],
    ["Test vers", "SUMMARY:Test vers", "SUMMARY Test vers"],
  ])("leaves only %s out of the iCloud calendar when %j becomes %j", (title, line, damaged) => {
    expect(listed(icloudFeed.replace(line, damaged))).toEqual(
      [
        "2026-12-23T00:00:00.000Z 2026-12-24T00:00:00.000Z Test hele dag all day",
        "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test dagelijks",
        "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test gewoon",
        "2026-12-23T14:00:00.000Z 2026-12-23T15:00:00.000Z Test vers",
        "2026-12-24T14:00:00.000Z 2026-12-24T15:00:00.000Z Test dagelijks aangepast",
        "2026-12-26T14:00:00.000Z 2026-12-26T15:00:00.000Z Test dagelijks",
        "2026-12-27T14:00:00.000Z 2026-12-27T15:00:00.000Z Test dagelijks",
      ].filter((event) => !event.endsWith(title)),
    );
  });

  it("leaves the changed occurrence of its series in place", () => {
    const damaged = icloudFeed.replace("RRULE:FREQ=DAILY;INTERVAL=1", "RRULE:FREQ=FOO");
    expect(listed(damaged).filter((event) => event.includes("dagelijks"))).toEqual(["2026-12-24T14:00:00.000Z 2026-12-24T15:00:00.000Z Test dagelijks aangepast"]);
  });

  it("does not bring back the occurrence it changed", () => {
    const damaged = icloudFeed.replace("SUMMARY:Test dagelijks aangepast", "SUMMARY Test dagelijks aangepast");
    expect(startsOf(damaged, dayRange("2026-12-24", "2026-12-25"))).toEqual([]);
  });

  it.each(["Begin: 10 am", "END: of the talk"])("is left out by itself when text that ran on reads %s", (text) => {
    expect(startsOf(feed([["UID:a", "DTSTART:20261222T090000Z", "DURATION:PT1H", text], standup]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it("stays when only its alarm has the line", () => {
    const alarm = ["BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER -PT15M", "END:VALARM"];
    expect(startsOf(feed([[...standup, ...alarm]]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });
});

describe("an indented line", () => {
  it.each(["  b", "  ", " \t"])("belongs to the line before it, also after an empty line: %j", (indented) => {
    expect(startsOf(feed([[...standup, "DESCRIPTION:a", "", indented]]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it.each(["END:VEVENT", "BEGIN:VALARM", "END:VALARM"])("does not keep %s from being read", (edge) => {
    const text = feed([[...standup, "BEGIN:VALARM", "ACTION:DISPLAY", "END:VALARM"]]);
    expect(startsOf(text.replace(edge, `${edge}\r\n  X:y`))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it.each([["", "  "], ["", "", "   "], ["  "]])("does not count at the end of the feed: %j, %j, %j", (...ending) => {
    expect(startsOf(feed([standup]) + ending.join("\r\n"))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });
});

describe("a line that cannot be read outside the events", () => {
  it("costs only itself in the calendar", () => {
    expect(startsOf(feed([standup], ["X-WR-CALDESC Work"]))).toEqual(["2026-12-21T09:00:00.000Z"]);
  });

  it.each([
    ["TZID:Office", "2026-12-21T09:00:00.000Z"],
    ["TZID:America/New_York", "2026-12-21T14:00:00.000Z"],
  ])("sets aside the time zone %s it is in", (name, start) => {
    const damaged = newYorkUnderAnotherName.map((line) => (line.startsWith("RRULE") ? "RRULE:FREQ=FOO" : line.replace("TZID:Office", name)));
    expect(startsOf(feed([["UID:a", `DTSTART;${name.replace(":", "=")}:20261221T090000`, "DURATION:PT1H"]], damaged))).toEqual([start]);
  });

  it("does not hold up the server when nearly every line is one", () => {
    const text = feed([standup], Array.from({ length: 1_000_000 }, () => "X;A"));
    const startedAt = performance.now();

    expect(() => readCalendarFeed(text, week)).toThrow(NotACalendar);
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });
});

describe("the name of the calendar", () => {
  it("is the name in the feed", () => {
    expect(readCalendarFeed(icloudFeed, week).name).toBe("Huygen test");
  });

  it("is written as the user typed it", () => {
    expect(readCalendarFeed(feed([standup], ["X-WR-CALNAME:Work\\, private\\; 2026"]), week).name).toBe("Work, private; 2026");
  });

  it("is none when the feed has none", () => {
    expect(readCalendarFeed(feed([standup]), week).name).toBeNull();
  });
});

describe("working out a series", () => {
  const promptly = 3000;
  const tenYears = ["DTSTART:20161221T090000Z", "DTEND:20161221T091500Z"];

  function millisecondsFor(text: string) {
    const start = performance.now();
    const events = startsOf(text);
    return { events, took: performance.now() - start };
  }

  it("is prompt for a daily series of ten years, with and without an end", () => {
    for (const rule of ["RRULE:FREQ=DAILY", "RRULE:FREQ=DAILY;COUNT=5000", "RRULE:FREQ=DAILY;UNTIL=20301221T090000Z"]) {
      const { events, took } = millisecondsFor(feed([["UID:a", ...tenYears, rule]]));
      expect(events).toHaveLength(8);
      expect(took).toBeLessThan(promptly);
    }
  });

  it.each([
    "FREQ=SECONDLY",
    "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=DAILY;INTERVAL=7;BYDAY=TU",
    "FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=MONTHLY;BYDAY=1MO;BYMONTHDAY=20",
    "FREQ=MONTHLY;INTERVAL=12;BYDAY=5MO",
    "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30",
    "FREQ=YEARLY;BYMONTH=4;BYDAY=1MO;BYMONTHDAY=20",
    "FREQ=DAILY;BYYEARDAY=1",
  ])("ends for the rule %s and keeps the other events", (rule) => {
    const { events, took } = millisecondsFor(feed([["UID:a", ...tenYears, `RRULE:${rule}`], standup]));
    expect(events).toContain("2026-12-21T09:00:00.000Z");
    expect(took).toBeLessThan(promptly);
  });

  it.each([
    ["20240801", "FREQ=MONTHLY;INTERVAL=3;BYMONTH=1,4;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"],
    ["20260801", "FREQ=MONTHLY;INTERVAL=2;BYMONTH=3;BYDAY=FR;BYSETPOS=-1"],
    ["20260201", "FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO"],
    ["16010101", "FREQ=MONTHLY;COUNT=9000;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"],
  ])("keeps the other events next to a series from %s with the rule %s", (start, rule) => {
    const { events, took } = millisecondsFor(feed([["UID:a", `DTSTART:${start}T090000Z`, "DURATION:PT1H", `RRULE:${rule}`], standup]));
    expect(events).toEqual(["2026-12-21T09:00:00.000Z"]);
    expect(took).toBeLessThan(promptly);
  });

  it.each(["SECONDLY", "MINUTELY", "HOURLY", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"])("gives only the start of a %s series with an interval past the range", (frequency) => {
    for (const end of ["", ";COUNT=5"]) {
      const huge = ["UID:a", "DTSTART:20261222T090000Z", "DURATION:PT1H", `RRULE:FREQ=${frequency};INTERVAL=9999999999999999${end}`];
      const longAgo = ["UID:b", "DTSTART:20160201T090000Z", ...huge.slice(2)];
      const { events, took } = millisecondsFor(feed([huge, longAgo, standup]));
      expect(events).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-22T09:00:00.000Z"]);
      expect(took).toBeLessThan(promptly);
    }
  });

  it("gives the other days of the first week when the interval is past the range", () => {
    const series = ["UID:a", "DTSTART:20261221T090000Z", "DURATION:PT1H", "RRULE:FREQ=WEEKLY;INTERVAL=9999999999999999;BYDAY=MO,WE"];
    expect(startsOf(feed([series]))).toEqual(["2026-12-21T09:00:00.000Z", "2026-12-23T09:00:00.000Z"]);
  });

  it("is prompt for many costly series that are over before the range ends", () => {
    const quarterly = Array.from({ length: 10 }, (_, index) => [`UID:${index}`, "DTSTART:20240801T090000Z", "DURATION:PT1H", "RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTH=1,4;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"]);
    const { events, took } = millisecondsFor(feed([...quarterly, standup]));
    expect(events).toEqual(["2026-12-21T09:00:00.000Z"]);
    expect(took).toBeLessThan(promptly);
  });

  it("is prompt for a large calendar in a zone the feed does not define", () => {
    const meetings = Array.from({ length: 5000 }, (_, index) => [`UID:${index}`, "DTSTART;TZID=Europe/Amsterdam:20240108T100000", "DURATION:PT1H"]);
    const { events, took } = millisecondsFor(feed([...meetings, standup]));
    expect(events).toEqual(["2026-12-21T09:00:00.000Z"]);
    expect(took).toBeLessThan(promptly);
  });

  it("is prompt for many monthly series of ten years together", () => {
    const series = Array.from({ length: 100 }, (_, index) => [
      `UID:${index}`,
      "DTSTART;TZID=Europe/Amsterdam:20160129T150000",
      "DURATION:PT1H",
      index % 2 ? "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1" : "RRULE:FREQ=MONTHLY;BYDAY=4WE",
    ]);
    const start = performance.now();
    const starts = startsOf(feed(series, icloudZone), dayRange("2026-12-20", "2027-01-01"));
    expect(new Set(starts)).toEqual(new Set(["2026-12-23T14:00:00.000Z", "2026-12-31T14:00:00.000Z"]));
    expect(starts).toHaveLength(100);
    expect(performance.now() - start).toBeLessThan(promptly);
  });

  it("counts as a calendar that cannot be reached when it takes too long, and gives no part of the events", () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
    try {
      const slow = Array.from({ length: 20 }, (_, index) => [`UID:${index}`, ...tenYears, "RRULE:FREQ=DAILY;COUNT=5000"]);
      expect(() => readCalendarFeed(feed([standup, ...slow]), week)).toThrow(CalendarUnavailable);
    } finally {
      clock.mockRestore();
    }
  });

  it("is not held up by a time zone that changes every second", () => {
    const restless = ["BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam", "BEGIN:STANDARD", "DTSTART:19700101T000000", "RRULE:FREQ=SECONDLY", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0100", "END:STANDARD", "END:VTIMEZONE"];
    const { events, took } = millisecondsFor(feed([["UID:a", "DTSTART;TZID=Europe/Amsterdam:20261221T100000", "DURATION:PT1H"]], restless));
    expect(events).toEqual(["2026-12-21T09:00:00.000Z"]);
    expect(took).toBeLessThan(promptly);
  });
});

describe("a text that is not a calendar", () => {
  it.each([
    ["an empty text", ""],
    ["a page", "<!DOCTYPE html><html><body>Sign in</body></html>"],
    ["an answer in JSON", '{"error":"not found"}'],
    ["a contact", "BEGIN:VCARD\r\nVERSION:4.0\r\nFN:Ann\r\nEND:VCARD\r\n"],
    ["a calendar cut short", icloudFeed.slice(0, 1000)],
  ])("is refused: %s", (_, text) => {
    expect(() => readCalendarFeed(text, week)).toThrow(NotACalendar);
  });
});

describe("a line that goes on and on", () => {
  it.each([
    ["in one piece", ";A=b".repeat(256 * 1024)],
    ["folded", ";A=b\r\n ".repeat(256 * 1024)],
  ])("%s does not hold up the server and costs only itself", (_, parameters) => {
    const text = ["BEGIN:VCALENDAR", `X-LONG${parameters}:v`, "X-WR-CALNAME:Wo", " rk", "END:VCALENDAR", ""].join("\r\n");
    const startedAt = performance.now();

    expect(calendarNameIn(text)).toBe("Work");
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });
});
