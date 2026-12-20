import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { colleagueOf } from "../../test/members";
import type { Subscription } from "./billing-port";
import { fakeBillingPort } from "./fake-billing-port";
import { createIdentity, Forbidden, type Actor } from "./identity";
import { NoSubscriptionToManage, SubscriptionAlreadyActive, keepSubscription, openCustomerPortal, startCheckout } from "./subscription";
import { leaveWorkspace, transferOwnership } from "./team-changes";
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
    cancelAt: null,
    pricePerMember: { amount: 9000, currency: "EUR" },
    ...changes,
  };
}

const afterFreeAccess = new Date(Date.now() + 31 * day);

function eventAbout({ id, workspaceId }: Subscription) {
  return { eventId: `evt_${randomUUID()}`, subscriptionId: id, workspaceId: workspaceId! };
}

async function subscriptionRecords(owner: Actor) {
  const records = await listAuditRecords(database, owner, owner.workspaceId);
  return records.filter(({ action }) => action === "workspace.subscription_changed");
}

describe("keepSubscription", () => {
  it("stores the subscription with the workspace, which then has the paid plan after its free access", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);

    expect(await keepSubscription(database, billing, eventAbout(subscription))).toEqual({ handled: true });

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({
      plan: "paid",
      subscription: {
        status: "active",
        interval: "year",
        quantity: 3,
        currentPeriodEnd: new Date("2027-12-19T15:00:00Z"),
        cancelAt: null,
        pricePerMember: { amount: 9000, currency: "EUR" },
      },
    });
  });

  it("keeps the paid plan while a failed payment is retried, and shows the owner that it is past due", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { status: "past_due" });
    billing.keep(subscription);

    await keepSubscription(database, billing, eventAbout(subscription));

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({
      plan: "paid",
      subscription: { status: "past_due" },
    });
  });

  it("shows the owner when a subscription set to cancel ends, with the paid plan until then", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { cancelAt: new Date("2027-12-19T15:00:00Z") });
    billing.keep(subscription);

    await keepSubscription(database, billing, eventAbout(subscription));

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({
      plan: "paid",
      subscription: { status: "active", cancelAt: new Date("2027-12-19T15:00:00Z") },
    });
  });

  it("shows the next payment again once the owner withdraws the cancellation", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { cancelAt: new Date("2027-12-19T15:00:00Z") });
    billing.keep(subscription);
    await keepSubscription(database, billing, eventAbout(subscription));
    billing.keep({ ...subscription, cancelAt: null });

    await keepSubscription(database, billing, eventAbout(subscription));

    expect((await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).subscription).toMatchObject({ cancelAt: null });
  });

  it("ignores an event it has already handled", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { quantity: 2 });
    billing.keep(subscription);
    const event = eventAbout(subscription);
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
    await keepSubscription(database, billing, eventAbout(subscription));
    billing.keep({ ...subscription, status: "canceled" });

    await keepSubscription(database, billing, eventAbout(subscription));

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({ plan: "free", subscription: null });
  });

  it("keeps the paid subscription when an event about an older, ended one of the workspace arrives", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const older = subscriptionOf(owner, { status: "canceled" });
    const current = subscriptionOf(owner, { quantity: 4 });
    billing.keep(older);
    billing.keep(current);
    await keepSubscription(database, billing, eventAbout(current));

    expect(await keepSubscription(database, billing, eventAbout(older))).toEqual({ handled: false });

    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription).toMatchObject({ status: "active", quantity: 4 });
  });

  it("keeps the paid subscription when a second paid one of the workspace arrives, and takes a new one after it ended", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const first = subscriptionOf(owner, { quantity: 2 });
    const second = subscriptionOf(owner, { quantity: 7 });
    billing.keep(first);
    billing.keep(second);
    await keepSubscription(database, billing, eventAbout(first));

    expect(await keepSubscription(database, billing, eventAbout(second))).toEqual({ handled: false });
    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription?.quantity).toBe(2);

    billing.keep({ ...first, status: "canceled" });
    await keepSubscription(database, billing, eventAbout(first));
    await keepSubscription(database, billing, eventAbout(second));
    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription?.quantity).toBe(7);
  });

  it("ignores an event of a workspace that no longer exists, or about a subscription of another workspace", async () => {
    const billing = fakeBillingPort();
    const owner = await signUp();
    const other = await signUp();
    const ofAGoneWorkspace = subscriptionOf(owner, { workspaceId: randomUUID() });
    const ofTheOther = subscriptionOf(other);
    billing.keep(ofAGoneWorkspace);
    billing.keep(ofTheOther);

    expect(await keepSubscription(database, billing, eventAbout(ofAGoneWorkspace))).toEqual({ handled: false });
    expect(await keepSubscription(database, billing, { ...eventAbout(ofTheOther), workspaceId: owner.workspaceId })).toEqual({ handled: false });
    expect((await getWorkspacePlan(database, owner, { billing: true })).subscription).toBeNull();
  });

  it("writes the change of the subscription in the audit log, as done by the billing provider", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner, { customerId: "cus_Audit" });
    billing.keep(subscription);
    const event = eventAbout(subscription);

    await keepSubscription(database, billing, event);
    await keepSubscription(database, billing, event);

    expect(await subscriptionRecords(owner)).toEqual([
      expect.objectContaining({
        actorUserId: "billing-provider",
        before: {
          stripeCustomerId: null,
          subscriptionId: null,
          subscriptionStatus: null,
          subscriptionInterval: null,
          subscriptionQuantity: null,
          subscriptionPeriodEnd: null,
          subscriptionCancelAt: null,
          subscriptionPricePerMemberAmount: null,
          subscriptionPricePerMemberCurrency: null,
        },
        after: {
          stripeCustomerId: "cus_Audit",
          subscriptionId: subscription.id,
          subscriptionStatus: "active",
          subscriptionInterval: "year",
          subscriptionQuantity: 3,
          subscriptionPeriodEnd: "2027-12-19T15:00:00.000Z",
          subscriptionCancelAt: null,
          subscriptionPricePerMemberAmount: 9000,
          subscriptionPricePerMemberCurrency: "EUR",
        },
      }),
    ]);
  });

  it("writes nothing in the audit log for an event it ignores", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const first = subscriptionOf(owner);
    const second = subscriptionOf(owner);
    billing.keep(first);
    billing.keep(second);
    await keepSubscription(database, billing, eventAbout(first));

    await keepSubscription(database, billing, eventAbout(second));

    expect(await subscriptionRecords(owner)).toHaveLength(1);
  });

  it("stores the newest state when two events about the subscription are handled at the same time", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);
    await keepSubscription(database, billing, eventAbout(subscription));
    const releaseFirstRead = billing.holdNextRead();

    const updated = keepSubscription(database, billing, eventAbout(subscription));
    await new Promise((resolve) => setTimeout(resolve, 200));
    billing.keep({ ...subscription, status: "canceled" });
    const deleted = keepSubscription(database, billing, eventAbout(subscription));
    await new Promise((resolve) => setTimeout(resolve, 200));
    releaseFirstRead();
    await Promise.all([updated, deleted]);

    expect(await getWorkspacePlan(database, owner, { billing: true, now: afterFreeAccess })).toMatchObject({ plan: "free", subscription: null });
  });
});

describe("the plan of a workspace with a subscription", () => {
  it("shows admins the plan but not what the workspace pays", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();
    const subscription = subscriptionOf(owner);
    billing.keep(subscription);
    await keepSubscription(database, billing, eventAbout(subscription));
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
    await keepSubscription(database, billing, eventAbout(subscription));

    await expect(startCheckout(database, owner, billing, { interval: "month", ...returnUrls })).rejects.toThrow(SubscriptionAlreadyActive);

    billing.keep({ ...subscription, status: "canceled" });
    await keepSubscription(database, billing, eventAbout(subscription));
    await startCheckout(database, owner, billing, { interval: "month", ...returnUrls });
    expect(billing.lastCheckout()).toMatchObject({ customerId: "cus_Ada" });
  });

  it("does not exist without billing", async () => {
    const owner = await signUp();

    await expect(startCheckout(database, owner, null, { interval: "month", ...returnUrls })).rejects.toThrow(BillingNotConfigured);
  });
});

const planPage = "https://huygen.example/settings/plan";

describe("openCustomerPortal", () => {
  async function paying(owner: Actor, billing = fakeBillingPort()) {
    const subscription = subscriptionOf(owner, { customerId: "cus_Portal" });
    billing.keep(subscription);
    await keepSubscription(database, billing, eventAbout(subscription));
    return billing;
  }

  it("opens the Stripe customer portal of the workspace for the owner, which returns to the plan page", async () => {
    const owner = await signUp();
    const billing = await paying(owner);

    expect(await openCustomerPortal(database, owner, billing, { returnUrl: planPage })).toEqual({ url: "https://portal.stripe.example/1" });
    expect(billing.portals).toEqual([{ customerId: "cus_Portal", returnUrl: planPage }]);
  });

  it("is only for the owner", async () => {
    const owner = await signUp();
    const billing = await paying(owner);
    const admin = await colleagueOf(database, identity, owner, "admin");
    const member = await colleagueOf(database, identity, owner, "member");

    await expect(openCustomerPortal(database, admin, billing, { returnUrl: planPage })).rejects.toThrow("Only the owner manages the subscription.");
    await expect(openCustomerPortal(database, member, billing, { returnUrl: planPage })).rejects.toThrow(Forbidden);
    expect(billing.portals).toEqual([]);
  });

  it("opens the portal of the existing subscription for a new owner after a transfer of ownership", async () => {
    const owner = await signUp();
    const billing = await paying(owner);
    const admin = await colleagueOf(database, identity, owner, "admin");
    await transferOwnership(database, owner, admin.userId);
    const newOwner: Actor = { ...admin, role: "owner" };

    await openCustomerPortal(database, newOwner, billing, { returnUrl: planPage });
    await expect(openCustomerPortal(database, { ...owner, role: "admin" }, billing, { returnUrl: planPage })).rejects.toThrow(Forbidden);

    expect(billing.portals).toEqual([{ customerId: "cus_Portal", returnUrl: planPage }]);
  });

  it("refuses a workspace that never paid", async () => {
    const owner = await signUp();
    const billing = fakeBillingPort();

    await expect(openCustomerPortal(database, owner, billing, { returnUrl: planPage })).rejects.toThrow(NoSubscriptionToManage);
    expect(billing.portals).toEqual([]);
  });

  it("does not exist without billing", async () => {
    const owner = await signUp();

    await expect(openCustomerPortal(database, owner, null, { returnUrl: planPage })).rejects.toThrow(BillingNotConfigured);
  });
});
