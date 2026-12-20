import { fakeBillingPort } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { createApi, stripeConfigurationFrom } from "../src/index";
import { api, joined, signUp, sharedDatabaseOptions } from "./api";

const stripe = {
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
};

const billing = fakeBillingPort();
const withBilling = createApi({ ...sharedDatabaseOptions, stripe: stripeConfigurationFrom(stripe), billing });

function checkout(cookie: string, body: unknown, to = withBilling) {
  return to.request("/v1/workspace/plan/checkout", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /v1/workspace/plan", () => {
  it("shows the owner the plan and the days of free access left", async () => {
    const { cookie } = await signUp();

    const response = await withBilling.request("/v1/workspace/plan", { headers: { cookie } });

    expect(response.status).toBe(200);
    const plan = (await response.json()) as { plan: string; daysOfFreeAccessLeft: number; freeAccessUntil: string };
    expect(plan).toMatchObject({ plan: "paid", daysOfFreeAccessLeft: 30, subscription: null });
    expect(Date.parse(plan.freeAccessUntil)).toBeGreaterThan(Date.now());
  });

  it("refuses a member", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");

    const response = await withBilling.request("/v1/workspace/plan", { headers: { cookie: member.cookie } });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Only the owner and admins see the plan." });
  });

  it("answers 404 without billing configured", async () => {
    const { cookie } = await signUp();

    const response = await api.request("/v1/workspace/plan", { headers: { cookie } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Billing is not set up on this server." });
  });
});

describe("POST /v1/workspace/plan/checkout", () => {
  it("sends the owner to Stripe Checkout for every active member, and back to the plan page", async () => {
    const owner = await signUp();
    await joined(owner.cookie, "member");

    const response = await checkout(owner.cookie, { interval: "year" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: `https://checkout.stripe.example/${billing.checkouts.length}` });
    expect(billing.lastCheckout()).toMatchObject({
      workspaceId: owner.session.workspaceId,
      interval: "year",
      quantity: 2,
      customerEmail: owner.email,
      successUrl: "http://localhost/settings/plan?checkout=completed",
      cancelUrl: "http://localhost/settings/plan",
    });
  });

  it("refuses an admin", async () => {
    const owner = await signUp();
    const admin = await joined(owner.cookie, "admin");

    const response = await checkout(admin.cookie, { interval: "month" });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Only the owner pays for the plan." });
  });

  it("refuses an interval that is not a month or a year", async () => {
    const owner = await signUp();

    expect((await checkout(owner.cookie, { interval: "week" })).status).toBe(422);
  });

  it("answers 404 without billing configured", async () => {
    const owner = await signUp();

    expect((await checkout(owner.cookie, { interval: "month" }, api)).status).toBe(404);
  });
});

describe("the Stripe configuration", () => {
  it("is absent without any of the four variables", () => {
    expect(stripeConfigurationFrom({})).toBeNull();
    expect(stripeConfigurationFrom({ STRIPE_SECRET_KEY: " " })).toBeNull();
  });

  it("takes the four variables", () => {
    expect(stripeConfigurationFrom(stripe)).toEqual({
      secretKey: "sk_test_123",
      webhookSecret: "whsec_123",
      priceMonthly: "price_monthly",
      priceYearly: "price_yearly",
    });
  });

  it("refuses a partial configuration, naming the variables that are missing", () => {
    expect(() => stripeConfigurationFrom({ STRIPE_SECRET_KEY: "sk_test_123", STRIPE_PRICE_MONTHLY: "price_monthly" })).toThrow(
      "Billing needs all four Stripe variables; set STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_YEARLY, or leave out STRIPE_SECRET_KEY and STRIPE_PRICE_MONTHLY to run without billing.",
    );
  });
});
