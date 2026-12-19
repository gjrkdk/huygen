import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf } from "../../test/members";
import type { Subscription } from "./billing-port";
import { fakeBillingPort } from "./fake-billing-port";
import { createIdentity, Forbidden, type Actor } from "./identity";
import { SubscriptionAlreadyActive, keepSubscription, startCheckout } from "./subscription";
import { leaveWorkspace } from "./team-changes";
import { BillingNotConfigured, getWorkspacePlan } from "./workspace-plan";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const day = 24 * 60 * 60 * 1000;

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

function subscriptionOf(owner: Actor, changes: Partial<Subscription> = {}): Subscription {
  return {
    id: `sub_${randomUUID()}`,
    customerId: "cus_Q1",
    workspaceId: owner.workspaceId,
    status: "active",
    interval: "year",
    quantity: 3,
    currentPeriodEnd: new Date("2027-12-19T15:00:00Z"),
    pricePerMember: { amount: 9000, currency: "EUR" },
    ...changes,
  };
}

const afterFreeAccess = new Date(Date.now() + 31 * day);

describe("keepSubscription", () => {
  it("stores the subscription with the workspace, which then has the paid plan after its free access", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);

    expect(await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id })).toEqual({ handled: true });

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({
      plan: "paid",
      subscription: {
        status: "active",
        interval: "year",
        quantity: 3,
        currentPeriodEnd: new Date("2027-12-19T15:00:00Z"),
        pricePerMember: { amount: 9000, currency: "EUR" },
      },
    });
  });

  it("ignores an event it has already handled", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { quantity: 2 });
    billing.keep(subscription);
    const event = { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id };
    await keepSubscription(database, billing, event);
    billing.keep({ ...subscription, quantity: 5 });

    expect(await keepSubscription(database, billing, event)).toEqual({ handled: false });

    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription?.quantity).toBe(2);
  });

  it("gives the free plan after the free access once the subscription is cancelled", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id });
    billing.keep({ ...subscription, status: "canceled" });

    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id });

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({ plan: "free", subscription: null });
  });

  it("keeps the paid subscription when an event about an older, ended one of the workspace arrives", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const older = subscriptionOf(owner, { status: "canceled" });
    const current = subscriptionOf(owner, { quantity: 4 });
    billing.keep(older);
    billing.keep(current);
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: current.id });

    expect(await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: older.id })).toEqual({ handled: false });

    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription).toMatchObject({ status: "active", quantity: 4 });
  });

  it("keeps the paid subscription when a second paid one of the workspace arrives, and takes a new one after it ended", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const first = subscriptionOf(owner, { quantity: 2 });
    const second = subscriptionOf(owner, { quantity: 7 });
    billing.keep(first);
    billing.keep(second);
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: first.id });

    expect(await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: second.id })).toEqual({ handled: false });
    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription?.quantity).toBe(2);

    billing.keep({ ...first, status: "canceled" });
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: first.id });
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: second.id });
    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription?.quantity).toBe(7);
  });

  it("ignores a subscription without a workspace, or of a workspace that no longer exists", async () => {
    const billing = fakeBillingPort();
    const owner = await signUp();
    const withoutWorkspace = subscriptionOf(owner, { workspaceId: null });
    const ofAnotherWorkspace = subscriptionOf(owner, { workspaceId: randomUUID() });
    billing.keep(withoutWorkspace);
    billing.keep(ofAnotherWorkspace);

    expect(await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: withoutWorkspace.id })).toEqual({ handled: false });
    expect(await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: ofAnotherWorkspace.id })).toEqual({ handled: false });
  });
});

describe("the plan of a workspace with a subscription", () => {
  it("shows admins the plan but not what the workspace pays", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id });
    const admin: Actor = { ...owner, role: "admin" };

    expect(await getWorkspacePlan(database, admin, { billing: true, now: afterFreeAccess })).toMatchObject({ plan: "paid", subscription: null });
  });
});

const returnUrls = { successUrl: "https://huygen.example/settings/plan?checkout=completed", cancelUrl: "https://huygen.example/settings/plan" };

describe("startCheckout", () => {
  it("asks for the chosen interval with one paid member for each active member, owner included, and returns to the plan page", async () => {
    const owner = await signUp();
    await colleagueOf(database, identity, owner, "admin");
    await colleagueOf(database, identity, owner, "member");
    const leaving = await colleagueOf(database, identity, owner, "member");
    await leaveWorkspace(database, leaving);
    const billing = fakeBillingPort();

    const checkout = await startCheckout(database, owner, billing, { interval: "month", ...returnUrls, now: afterFreeAccess });

    expect(checkout).toEqual({ url: "https://checkout.stripe.example/1" });
    expect(billing.lastCheckout()).toEqual({
      workspaceId: owner.workspaceId,
      interval: "month",
      quantity: 3,
      customerEmail: owner.email,
      customerId: null,
      trialEnd: null,
      ...returnUrls,
    });
  });

  it("lets the payments start when the free access ends", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const { freeAccessUntil } = await getWorkspacePlan(database, owner, { billing: true });

    await startCheckout(database, owner, billing, { interval: "year", ...returnUrls });

    expect(billing.lastCheckout()).toMatchObject({ interval: "year", quantity: 1, trialEnd: freeAccessUntil });
  });

  it("charges at once when less than two days of free access are left, which is too short for a trial in Stripe", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();

    await startCheckout(database, owner, billing, { interval: "year", ...returnUrls, now: new Date(Date.now() + 28.5 * day) });

    expect(billing.lastCheckout()).toMatchObject({ trialEnd: null });
  });

  it("is only for the owner", async () => {
    const owner = await signUp();
    const admin = await colleagueOf(database, identity, owner, "admin");
    const billing = fakeBillingPort();

    await expect(startCheckout(database, admin, billing, { interval: "month", ...returnUrls })).rejects.toThrow(Forbidden);
    await expect(startCheckout(database, admin, billing, { interval: "month", ...returnUrls })).rejects.toThrow("Only the owner pays for the plan.");
    expect(billing.checkouts).toEqual([]);
  });

  it("refuses a workspace that already pays, and reuses the customer of an ended subscription", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { customerId: "cus_Ada" });
    billing.keep(subscription);
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id });

    await expect(startCheckout(database, owner, billing, { interval: "month", ...returnUrls })).rejects.toThrow(SubscriptionAlreadyActive);

    billing.keep({ ...subscription, status: "canceled" });
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId: subscription.id });
    await startCheckout(database, owner, billing, { interval: "month", ...returnUrls });
    expect(billing.lastCheckout()).toMatchObject({ customerId: "cus_Ada" });
  });

  it("does not exist without billing", async () => {
    const owner = await signUp();

    await expect(startCheckout(database, owner, null, { interval: "month", ...returnUrls })).rejects.toThrow(BillingNotConfigured);
  });
});
