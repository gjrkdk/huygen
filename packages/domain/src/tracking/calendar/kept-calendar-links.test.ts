import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarLinkReading } from "./calendar-link";
import { keptCalendarLinks } from "./kept-calendar-links";

const minute = 60 * 1000;
const work = { id: "work", userId: "ada" };
const calendar: CalendarLinkReading = { outcome: "calendar", text: "BEGIN:VCALENDAR" };

function counted(reading: () => Promise<CalendarLinkReading> = async () => calendar) {
  const read = vi.fn(reading);
  const kept = keptCalendarLinks();
  return { kept, read, ask: (link = work) => kept.readingOf(link, read) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("what a calendar link gave, kept in memory", () => {
  it("answers for 5 minutes after it was read, however often it is used", async () => {
    const { ask, read } = counted();

    expect(await ask()).toEqual(calendar);
    await vi.advanceTimersByTimeAsync(4 * minute);
    expect(await ask()).toEqual(calendar);
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(minute);
    await ask();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is read once for two questions at the same time, and apart for each link", async () => {
    const { ask, read } = counted();

    await Promise.all([ask(), ask(), ask({ id: "private", userId: "ada" })]);

    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each<[string, () => Promise<CalendarLinkReading>]>([
    ["stopped working", async () => ({ outcome: "stopped_working" })],
    ["could not be reached", async () => ({ outcome: "unreachable", reason: "failed" })],
    ["was refused", async () => ({ outcome: "refused", reason: "too_large" })],
    ["threw", () => Promise.reject(new Error("No connection."))],
  ])("is nothing when the link %s", async (_problem, reading) => {
    const { ask, read } = counted(reading);

    await ask().catch(() => null);
    await ask().catch(() => null);

    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is forgotten for one link, or for all links of a user", async () => {
    const { kept, ask, read } = counted();
    const [other, ofGrace] = [
      { id: "private", userId: "ada" },
      { id: "hers", userId: "grace" },
    ];
    const askAll = async () => {
      read.mockClear();
      for (const link of [work, other, ofGrace]) await ask(link);
      return read.mock.calls.length;
    };
    await askAll();

    kept.forgetLink("work");
    expect(await askAll()).toBe(1);

    kept.forgetLinksOf("ada");
    expect(await askAll()).toBe(2);
  });

  it("is not kept when it was forgotten while it was read", async () => {
    let answer: (reading: CalendarLinkReading) => void = () => {};
    const { kept, ask, read } = counted(() => new Promise((resolve) => (answer = resolve)));
    const asked = ask();
    kept.forgetLink("work");
    answer(calendar);
    await asked;

    void ask();

    expect(read).toHaveBeenCalledTimes(2);
  });
});
