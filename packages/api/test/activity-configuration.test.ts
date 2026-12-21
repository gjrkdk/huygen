import { describe, expect, it } from "vitest";
import { activityFrom } from "../src/activity-configuration";

describe("the activity configuration", () => {
  it("has no source when ACTIVITY_SOURCE is left out", () => {
    expect(activityFrom({})).toBeNull();
  });

  it("refuses another value", () => {
    expect(() => activityFrom({ ACTIVITY_SOURCE: "github" })).toThrow('ACTIVITY_SOURCE is "github"');
  });
});
