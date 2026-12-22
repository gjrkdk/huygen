import { describe, expect, it } from "vitest";
import { dayItems } from "../lib/day-items";

const hour = (id: string, startsAt: string | null) => ({ id, startsAt });
const suggestion = (eventId: string, startsAt: string) => ({ eventId, startsAt });

describe("the items of a day on the time page", () => {
  it("puts a suggestion between the hours before and after it, whatever order the hours were logged in", () => {
    const afternoon = hour("afternoon", "2026-12-18T14:00:00.000Z");
    const morning = hour("morning", "2026-12-18T08:00:00.000Z");
    const lunch = suggestion("lunch", "2026-12-18T11:00:00.000Z");

    expect(dayItems([afternoon, morning], [lunch])).toEqual([{ entry: morning }, { suggestion: lunch }, { entry: afternoon }]);
  });

  it("orders several suggestions among the hours by their start", () => {
    const nine = hour("nine", "2026-12-18T08:00:00.000Z");
    const late = suggestion("late", "2026-12-18T16:00:00.000Z");
    const early = suggestion("early", "2026-12-18T07:00:00.000Z");

    expect(dayItems([nine], [late, early])).toEqual([{ suggestion: early }, { entry: nine }, { suggestion: late }]);
  });

  it("keeps suggestions within the same minute in the order they were given", () => {
    const moment = suggestion("moment at 15:43", "2026-12-18T14:43:48.000Z");
    const stretch = suggestion("stretch from 15:43", "2026-12-18T14:43:00.000Z");

    expect(dayItems([], [moment, stretch])).toEqual([{ suggestion: moment }, { suggestion: stretch }]);
  });

  it("shows hours without times after the hours and suggestions that have them", () => {
    const typed = hour("typed", null);
    const timed = hour("timed", "2026-12-18T13:00:00.000Z");
    const meeting = suggestion("meeting", "2026-12-18T09:00:00.000Z");

    expect(dayItems([typed, timed], [meeting])).toEqual([{ suggestion: meeting }, { entry: timed }, { entry: typed }]);
  });

  it("keeps the order of the hours on a day without suggestions", () => {
    const afternoon = hour("afternoon", "2026-12-18T14:00:00.000Z");
    const typed = hour("typed", null);
    const morning = hour("morning", "2026-12-18T08:00:00.000Z");

    expect(dayItems([afternoon, typed, morning], [])).toEqual([{ entry: afternoon }, { entry: typed }, { entry: morning }]);
  });
});
