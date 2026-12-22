import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimeRange } from "../suggestion";
import { ActivityUnavailable, type ActivityMoment } from "./activity-source";
import { activityMoment } from "./fake-activity-source";
import { keptActivity } from "./kept-activity";

const minute = 60 * 1000;
const week = { from: new Date("2026-12-11T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };
const lastDay = { from: new Date("2026-12-18T00:00:00Z"), to: new Date("2026-12-19T00:00:00Z") };
const dayBefore = { from: new Date("2026-12-10T00:00:00Z"), to: new Date("2026-12-18T00:00:00Z") };
const early = activityMoment({ at: "2026-12-12T09:00:00Z" });
const late = activityMoment({ at: "2026-12-18T09:00:00Z" });

function countedActivity() {
  const kept = keptActivity();
  const read = vi.fn<(userId: string, range: TimeRange) => Promise<ActivityMoment[]>>(async () => [early, late]);
  return { kept, read, activity: kept.keeping({ provider: "github", momentsOf: read }) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the moments kept in memory", () => {
  it("answer the same days, and fewer of them, without asking the source again", async () => {
    const { activity, read } = countedActivity();

    expect(await activity.momentsOf("ada", week)).toEqual([early, late]);
    expect(await activity.momentsOf("ada", week)).toEqual([early, late]);
    expect(await activity.momentsOf("ada", lastDay)).toEqual([late]);

    expect(read).toHaveBeenCalledTimes(1);
  });

  it("cover more days than asked when those are named, for the list that follows", async () => {
    const { activity, read } = countedActivity();

    expect(await activity.momentsOf("ada", lastDay, week)).toEqual([late]);
    expect(await activity.momentsOf("ada", week)).toEqual([early, late]);

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("ada", week);
  });

  it("do not answer days they do not cover", async () => {
    const { activity, read } = countedActivity();

    await activity.momentsOf("ada", week);
    await activity.momentsOf("ada", dayBefore);
    await activity.momentsOf("ada", week);

    expect(read).toHaveBeenCalledTimes(2);
  });

  it("are gone 5 minutes after they were fetched, however often they were used", async () => {
    const { activity, read } = countedActivity();
    await activity.momentsOf("ada", week);

    vi.advanceTimersByTime(5 * minute - 1);
    await activity.momentsOf("ada", week);
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);

    expect(vi.getTimerCount()).toBe(0);
    await activity.momentsOf("ada", week);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("are never another user's", async () => {
    const { activity, read } = countedActivity();
    read.mockImplementation(async (userId) => (userId === "ada" ? [early] : [late]));

    expect(await activity.momentsOf("ada", week)).toEqual([early]);
    expect(await activity.momentsOf("grace", week)).toEqual([late]);
    expect(await activity.momentsOf("ada", week)).toEqual([early]);
  });

  it("are gone as soon as they are forgotten, for that user only", async () => {
    const { activity, kept, read } = countedActivity();
    await activity.momentsOf("ada", week);
    await activity.momentsOf("grace", week);

    kept.forget("ada");

    expect(vi.getTimerCount()).toBe(1);
    await activity.momentsOf("grace", week);
    expect(read).toHaveBeenCalledTimes(2);
    await activity.momentsOf("ada", week);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("do not include what was still being fetched when they were forgotten", async () => {
    const { activity, kept, read } = countedActivity();
    const fetching = activity.momentsOf("ada", week);

    kept.forget("ada");
    await fetching;

    expect(vi.getTimerCount()).toBe(0);
    await activity.momentsOf("ada", week);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("are fetched once for two lists asked at the same time", async () => {
    const { activity, read } = countedActivity();

    await Promise.all([activity.momentsOf("ada", week), activity.momentsOf("ada", week)]);

    expect(read).toHaveBeenCalledTimes(1);
  });

  it("are not kept from a source that could not be reached, while those of another source are", async () => {
    const { activity, kept, read } = countedActivity();
    const down = vi.fn(async () => {
      throw new ActivityUnavailable();
    });
    const linear = kept.keeping({ provider: "linear", momentsOf: down });

    await activity.momentsOf("ada", week);
    await expect(linear.momentsOf("ada", week)).rejects.toThrow(ActivityUnavailable);
    await activity.momentsOf("ada", week);
    await expect(linear.momentsOf("ada", week)).rejects.toThrow(ActivityUnavailable);

    expect(read).toHaveBeenCalledTimes(1);
    expect(down).toHaveBeenCalledTimes(2);
  });
});
