import { describe, expect, it } from "vitest";
import { showsFreeAccess, showsPaymentFailed } from "../lib/plan";

describe("the free access line on the plan page", () => {
  it("shows while free access lasts, on either plan", () => {
    expect(showsFreeAccess({ plan: "paid", daysOfFreeAccessLeft: 12 })).toBe(true);
    expect(showsFreeAccess({ plan: "free", daysOfFreeAccessLeft: 1 })).toBe(true);
  });

  it("shows on the free plan after free access ended", () => {
    expect(showsFreeAccess({ plan: "free", daysOfFreeAccessLeft: 0 })).toBe(true);
  });

  it("is hidden on a paid plan whose free access ended", () => {
    expect(showsFreeAccess({ plan: "paid", daysOfFreeAccessLeft: 0 })).toBe(false);
  });
});

describe("the notice that a payment failed", () => {
  it("shows while the subscription is past due", () => {
    expect(showsPaymentFailed({ subscription: { status: "past_due" } })).toBe(true);
  });

  it("is hidden while the subscription is paid or trialing, and without a subscription", () => {
    expect(showsPaymentFailed({ subscription: { status: "active" } })).toBe(false);
    expect(showsPaymentFailed({ subscription: { status: "trialing" } })).toBe(false);
    expect(showsPaymentFailed({ subscription: null })).toBe(false);
  });
});
