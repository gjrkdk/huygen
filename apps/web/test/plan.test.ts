import { describe, expect, it } from "vitest";
import { showsFreeAccess } from "../lib/plan";

describe("the free access line on the plan page", () => {
  it("shows while free access lasts, on either plan", () => {
    expect(showsFreeAccess({ plan: "paid", daysOfFreeAccessLeft: 12 })).toBe(true);
    expect(showsFreeAccess({ plan: "free", daysOfFreeAccessLeft: 1 })).toBe(true);
  });

  it("shows on the free plan after free access ended", () => {
    expect(showsFreeAccess({ plan: "free", daysOfFreeAccessLeft: 0 })).toBe(true);
  });

  it("is hidden on a paid plan whose free access ended, as an admin of a paying workspace sees it", () => {
    expect(showsFreeAccess({ plan: "paid", daysOfFreeAccessLeft: 0 })).toBe(false);
  });
});
