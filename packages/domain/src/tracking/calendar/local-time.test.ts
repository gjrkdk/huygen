import { describe, expect, it } from "vitest";
import { localDateOf, startOfDayIn } from "./local-time";

function dayBefore(date: string) {
  const moment = new Date(`${date}T12:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() - 1);
  return moment.toISOString().slice(0, 10);
}

describe("the start of a day in a time zone", () => {
  it.each([
    ["Europe/Amsterdam", "2026-12-18"],
    ["Europe/Amsterdam", "2026-03-29"],
    ["Europe/Amsterdam", "2026-10-25"],
    ["America/Santiago", "2026-09-06"],
    ["America/Santiago", "2026-04-05"],
    ["America/Havana", "2026-03-08"],
    ["America/Havana", "2026-11-01"],
    ["Asia/Tokyo", "2026-12-18"],
  ])("is the first moment of %s that falls on %s", (timeZone, date) => {
    const start = startOfDayIn(date, timeZone);

    expect(localDateOf(start, timeZone)).toBe(date);
    expect(localDateOf(new Date(start.getTime() - 1000), timeZone)).toBe(dayBefore(date));
  });

  it("is midnight on an ordinary day in Amsterdam", () => {
    expect(startOfDayIn("2026-12-18", "Europe/Amsterdam").toISOString()).toBe("2026-12-17T23:00:00.000Z");
  });
});
