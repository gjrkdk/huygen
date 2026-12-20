import { describe, expect, it } from "vitest";
import { calendarFrom } from "../src/calendar-configuration";

const dayInAmsterdam = { from: new Date("2026-12-10T23:00:00Z"), to: new Date("2026-12-18T23:00:00Z") };

describe("the calendar configuration", () => {
  it("uses Google when GOOGLE_CALENDAR is left out", () => {
    expect(calendarFrom({})).toBeNull();
  });

  it("gives every user a standup and a workshop on the day asked with the fake", async () => {
    const events = await calendarFrom({ GOOGLE_CALENDAR: "fake" })!.eventsOf("any user", dayInAmsterdam);

    expect(events.map(({ title, startsAt, endsAt }) => ({ title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }))).toEqual([
      { title: "Standup", startsAt: "2026-12-18T08:00:00.000Z", endsAt: "2026-12-18T08:15:00.000Z" },
      { title: "Acme workshop", startsAt: "2026-12-18T13:00:00.000Z", endsAt: "2026-12-18T14:30:00.000Z" },
    ]);
  });

  it("refuses another value", () => {
    expect(() => calendarFrom({ GOOGLE_CALENDAR: "outlook" })).toThrow('GOOGLE_CALENDAR is "outlook"');
  });
});
