import { randomUUID } from "node:crypto";
import { createDatabase, fakeBillingPort, keepSubscription, type Subscription } from "@huygen/domain";
import { describe, expect, inject, it } from "vitest";
import { createApi, stripeConfigurationFrom } from "../src/index";
import { stripeBilling } from "../src/stripe";
import { joined, signUp, sharedDatabaseOptions } from "./api";

const stripe = {
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
};

const database = createDatabase(inject("databaseUrl"));
const billing = fakeBillingPort();
const withBilling = createApi({ ...sharedDatabaseOptions, stripe: stripeConfigurationFrom(stripe), billing });

async function subscribed(workspaceId: string, quantity: number) {
  const subscription: Subscription = {
    id: `sub_${randomUUID()}`,
    customerId: "cus_Q1",
    workspaceId,
    status: "active",
    interval: "month",
    quantity,
    currentPeriodEnd: new Date("2027-01-20T12:00:00Z"),
    cancelAt: null,
    pricePerMember: { amount: 900, currency: "EUR" },
  };
  billing.keep(subscription);
  await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id, workspaceId });
  return subscription.id;
}

const configuration = stripeConfigurationFrom(stripe)!;

const stripeDown = createApi({
  ...sharedDatabaseOptions,
  stripe: configuration,
  billing: stripeBilling(configuration, {
    fetch: async () => Response.json({ error: { message: "Stripe is having a bad day." } }, { status: 500 }),
  }),
});

function call(method: string, path: string, cookie: string, body?: unknown, on = withBilling) {
  return on.request(path, {
    method,
    headers: { cookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("paid members", () => {
  it("removing a member and leaving set the quantity of the subscription", async () => {
    const owner = await signUp();
    const removed = await joined(owner.cookie, "member");
    const leaving = await joined(owner.cookie, "member");
    const subscriptionId = await subscribed(owner.session.workspaceId, 3);

    expect((await call("DELETE", `/v1/team/members/${removed.session.user.id}`, owner.cookie)).status).toBe(204);
    expect((await call("POST", "/v1/team/leave", leaving.cookie)).status).toBe(204);

    expect(billing.quantityChanges.filter((change) => change.subscriptionId === subscriptionId)).toEqual([
      { subscriptionId, quantity: 2 },
      { subscriptionId, quantity: 1 },
    ]);
  });

  it("deleting the workspace cancels its subscription", async () => {
    const owner = await signUp();
    const subscriptionId = await subscribed(owner.session.workspaceId, 1);

    expect((await call("DELETE", "/v1/workspace", owner.cookie, { name: "Unnamed workspace" })).status).toBe(204);

    expect(billing.cancellations).toContain(subscriptionId);
  });

  it("deleting the account cancels the subscription of the workspace it owns alone", async () => {
    const owner = await signUp();
    const subscriptionId = await subscribed(owner.session.workspaceId, 1);

    expect((await call("DELETE", "/v1/account", owner.cookie, { email: owner.email })).status).toBe(204);

    expect(billing.cancellations).toContain(subscriptionId);
  });

  it("answers 502 and keeps the member when Stripe refuses", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    await subscribed(owner.session.workspaceId, 2);

    const response = await call("DELETE", `/v1/team/members/${member.session.user.id}`, owner.cookie, undefined, stripeDown);

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("Stripe is having a bad day.") });
    const team = (await (await call("GET", "/v1/team", owner.cookie)).json()) as { members: { userId: string }[] };
    expect(team.members.map(({ userId }) => userId)).toContain(member.session.user.id);
  });
});
