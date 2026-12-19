import { describe, expect, it } from "vitest";
import { calendarFrom } from "../src/calendar-configuration";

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
