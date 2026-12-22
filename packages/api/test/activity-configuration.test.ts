import { describe, expect, it } from "vitest";
import { activityFrom } from "../src/activity-configuration";

describe("the activity configuration", () => {
  it("has no source when ACTIVITY_SOURCE is left out", () => {
    expect(activityFrom({})).toBeNull();
  });

  it.each([
    ["the days as they are", "2026-12-10T23:00:00Z", "2026-12-18T23:00:00Z"],
    ["the days with 6 hours around them", "2026-12-10T17:00:00Z", "2026-12-19T05:00:00Z"],
    ["one day with 6 hours around it", "2026-12-17T17:00:00Z", "2026-12-19T05:00:00Z"],
  ])("puts the fake work on the last day of %s", async (_, from, to) => {
    const { moments } = await activityFrom({ ACTIVITY_SOURCE: "fake" })!.momentsOf("ada", { from: new Date(from), to: new Date(to) });

    expect(moments.find(({ title }) => title === "Keep the session on Safari")!.at).toEqual(new Date("2026-12-18T08:32:00Z"));
  });

  it("puts the fake work on the last day when the clock changed in between", async () => {
    const range = { from: new Date("2026-10-18T16:00:00Z"), to: new Date("2026-10-27T05:00:00Z") };
    const { moments } = await activityFrom({ ACTIVITY_SOURCE: "fake" })!.momentsOf("ada", range);

    expect(moments.find(({ title }) => title === "Keep the session on Safari")!.at).toEqual(new Date("2026-10-26T08:32:00Z"));
  });

  it("refuses another value", () => {
    expect(() => activityFrom({ ACTIVITY_SOURCE: "github" })).toThrow('ACTIVITY_SOURCE is "github"');
  });
});
