import { describe, expect, it } from "vitest";
import { calendarFrom, calendarLinksFrom } from "../src/calendar-configuration";
import { readCalendarFeed } from "../src/calendar-feed";

const dayInAmsterdam = { from: new Date("2026-12-10T23:00:00Z"), to: new Date("2026-12-18T23:00:00Z") };

describe("the calendar configuration", () => {
  it("uses Google when GOOGLE_CALENDAR is left out", () => {
    expect(calendarFrom({})).toBeNull();
  });

  it("gives every user a weekly the day before, and a standup, a weekly and a workshop on the day asked with the fake", async () => {
    const events = await calendarFrom({ GOOGLE_CALENDAR: "fake" })!.eventsOf("any user", dayInAmsterdam);

    expect(
      events.map(({ title, seriesId, startsAt, endsAt }) => ({ title, seriesId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() })),
    ).toEqual([
      { title: "Weekly", seriesId: "weekly", startsAt: "2026-12-17T10:00:00.000Z", endsAt: "2026-12-17T11:00:00.000Z" },
      { title: "Standup", seriesId: null, startsAt: "2026-12-18T08:00:00.000Z", endsAt: "2026-12-18T08:15:00.000Z" },
      { title: "Weekly", seriesId: "weekly", startsAt: "2026-12-18T10:00:00.000Z", endsAt: "2026-12-18T11:00:00.000Z" },
      { title: "Acme workshop", seriesId: null, startsAt: "2026-12-18T13:00:00.000Z", endsAt: "2026-12-18T14:30:00.000Z" },
    ]);
    expect(new Set(events.map(({ id }) => id)).size).toBe(4);
  });

  it("refuses another value", () => {
    expect(() => calendarFrom({ GOOGLE_CALENDAR: "outlook" })).toThrow('GOOGLE_CALENDAR is "outlook"');
  });
});

describe("the configuration of calendar links", () => {
  it("reads the links themselves when CALENDAR_LINKS is left out", () => {
    expect(calendarLinksFrom({})).toBeNull();
  });

  it("gives the same calendar for any address with the fake", async () => {
    const read = calendarLinksFrom({ CALENDAR_LINKS: "fake" })!;

    const reading = await read("https://calendar.example/work.ics");

    expect(reading).toEqual(await read("https://other.example/"));
    if (reading.outcome !== "calendar") throw new Error("The fake gave no calendar.");
    const { name, events } = readCalendarFeed(reading.text, dayInAmsterdam);
    expect(name).toBe("Work");
    expect(events.slice(-1)).toMatchObject([{ title: "Client call", startsAt: new Date("2026-12-18T15:00:00Z"), endsAt: new Date("2026-12-18T16:00:00Z") }]);
  });

  it("gives a calendar once for an address with stops-working in it with the fake, and finds it stopped after that", async () => {
    const read = calendarLinksFrom({ CALENDAR_LINKS: "fake" })!;
    const address = "https://calendar.example/stops-working/1";

    expect(await read(address)).toMatchObject({ outcome: "calendar" });
    expect(await read(address)).toEqual({ outcome: "stopped_working" });
    expect(await read(address)).toEqual({ outcome: "stopped_working" });
    expect(await read("https://calendar.example/stops-working/2")).toMatchObject({ outcome: "calendar" });
  });

  it("refuses another value", () => {
    expect(() => calendarLinksFrom({ CALENDAR_LINKS: "icloud" })).toThrow('CALENDAR_LINKS is "icloud"');
  });
});
