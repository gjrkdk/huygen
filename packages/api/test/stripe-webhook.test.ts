import { createHmac, randomUUID } from "node:crypto";
import { createDatabase, fakeBillingPort } from "@huygen/domain";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createApi, stripeConfigurationFrom } from "../src/index";
import { subscriptionFromStripe } from "../src/stripe";
import { api, sharedDatabaseOptions, signUp } from "./api";
import checkoutCompleted from "./stripe/checkout-session-completed.json";
import subscriptionDeleted from "./stripe/customer-subscription-deleted.json";
import subscriptionUpdated from "./stripe/customer-subscription-updated.json";
import invoicePaymentFailed from "./stripe/invoice-payment-failed.json";
import recordedSubscription from "./stripe/subscription.json";

const webhookSecret = "whsec_for_tests";
const stripe = stripeConfigurationFrom({
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: webhookSecret,
  STRIPE_PRICE_MONTHLY: "price_monthly",
  STRIPE_PRICE_YEARLY: "price_yearly",
});
const database = createDatabase(inject("databaseUrl"));
afterAll(() => database.$client.end());
const billing = fakeBillingPort();
const withBilling = createApi({ ...sharedDatabaseOptions, stripe, billing });

const recordedWorkspaceId = "5b1d2a4e-8f3c-4d6a-9b7e-1c2d3e4f5a6b";
const recordedSubscriptionId = "sub_1QhuygenYearly4Members";

function ofWorkspace<T>(recorded: T, workspaceId: string, subscriptionId: string): T {
  return JSON.parse(JSON.stringify(recorded).replaceAll(recordedWorkspaceId, workspaceId).replaceAll(recordedSubscriptionId, subscriptionId));
}

function signatureOf(body: string, secret = webhookSecret) {
  const timestamp = Math.floor(Date.now() / 1000);
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

function deliver(event: unknown, { secret = webhookSecret, to = withBilling } = {}) {
  const body = JSON.stringify(event);
  return to.request("/webhooks/stripe", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signatureOf(body, secret) },
    body,
  });
}

async function paidWorkspace() {
  const owner = await signUp();
  const subscriptionId = `sub_${randomUUID()}`;
  const subscription = ofWorkspace(recordedSubscription, owner.session.workspaceId, subscriptionId);
  billing.keep(subscriptionFromStripe(subscription));
  const event = <T extends object>(recorded: T) => ({ ...ofWorkspace(recorded, owner.session.workspaceId, subscriptionId), id: `evt_${randomUUID()}` });
  return { owner, subscriptionId, subscription, event };
}

function endFreeAccessOf(workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    await sql`update workspaces set free_access_until = now() - interval '1 day' where id = ${workspaceId}`;
  });
}

async function planOf(cookie: string) {
  const response = await withBilling.request("/v1/workspace/plan", { headers: { cookie } });
  return (await response.json()) as { plan: string; subscription: Record<string, unknown> | null };
}

describe("POST /webhooks/stripe", () => {
  it("keeps the subscription of a completed checkout with the workspace", async () => {
    const { owner, event } = await paidWorkspace();

    const response = await deliver(event(checkoutCompleted));

    expect(response.status).toBe(200);
    expect((await planOf(owner.cookie)).subscription).toEqual({
      status: "active",
      interval: "year",
      quantity: 4,
      currentPeriodEnd: "2027-12-19T15:00:00.000Z",
      cancelAt: null,
      pricePerMember: { amount: 9000, currency: "EUR" },
    });
  });

  it("marks the subscription past due after a failed invoice payment, and the workspace keeps the paid plan", async () => {
    const { owner, subscription, subscriptionId, event } = await paidWorkspace();
    await deliver(event(checkoutCompleted));
    billing.keep(subscriptionFromStripe({ ...subscription, status: "past_due" }));

    const response = await deliver(event(invoicePaymentFailed));

    expect(response.status).toBe(200);
    expect(billing.reads.filter((read) => read === subscriptionId)).toHaveLength(2);
    expect(await planOf(owner.cookie)).toMatchObject({ plan: "paid", subscription: { status: "past_due" } });
  });

  it("ignores a failed payment of an invoice that is not of a subscription of a workspace", async () => {
    const { owner, subscriptionId, event } = await paidWorkspace();
    const failed = event(invoicePaymentFailed);

    const response = await deliver({ ...failed, data: { object: { ...failed.data.object, parent: null } } });

    expect(response.status).toBe(200);
    expect(billing.reads).not.toContain(subscriptionId);
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("shows the end date of a subscription set to cancel at the end of its period, and the free plan once it is deleted", async () => {
    const { owner, subscription, event } = await paidWorkspace();
    await endFreeAccessOf(owner.session.workspaceId);
    await deliver(event(checkoutCompleted));
    const cancelling = { ...subscription, cancel_at_period_end: true };
    billing.keep(subscriptionFromStripe(cancelling));

    await deliver(event(subscriptionUpdated));
    expect(await planOf(owner.cookie)).toMatchObject({ plan: "paid", subscription: { status: "active", cancelAt: "2027-12-19T15:00:00.000Z" } });

    billing.keep(subscriptionFromStripe({ ...cancelling, status: "canceled" }));
    await deliver(event(subscriptionDeleted));
    expect(await planOf(owner.cookie)).toMatchObject({ plan: "free", subscription: null });
  });

  it("follows an update and a deletion of the subscription", async () => {
    const { owner, subscription, event } = await paidWorkspace();
    await deliver(event(checkoutCompleted));
    const fiveMembers = { ...subscription, items: { ...subscription.items, data: [{ ...subscription.items.data[0]!, quantity: 5 }] } };
    billing.keep(subscriptionFromStripe(fiveMembers));

    await deliver(event(subscriptionUpdated));
    expect((await planOf(owner.cookie)).subscription).toMatchObject({ quantity: 5 });

    billing.keep(subscriptionFromStripe({ ...fiveMembers, status: "canceled" }));
    await deliver(event(subscriptionDeleted));
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("ignores an event it has already handled", async () => {
    const { owner, subscription, event } = await paidWorkspace();
    const completed = event(checkoutCompleted);
    await deliver(completed);
    billing.keep(subscriptionFromStripe({ ...subscription, status: "canceled" }));

    const repeated = await deliver(completed);

    expect(repeated.status).toBe(200);
    expect((await planOf(owner.cookie)).subscription).toMatchObject({ status: "active" });
  });

  it("answers 400 to an invalid signature and changes nothing", async () => {
    const { owner, event } = await paidWorkspace();

    const response = await deliver(event(checkoutCompleted), { secret: "whsec_someone_else" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The signature of this call is not valid." });
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("accepts an event it does not handle", async () => {
    const response = await deliver({ id: `evt_${randomUUID()}`, object: "event", type: "customer.created", data: { object: { id: "cus_1" } } });

    expect(response.status).toBe(200);
  });

  it("ignores a completed checkout without a workspace and does not read the subscription", async () => {
    const { owner, subscriptionId, event } = await paidWorkspace();
    const completed = event(checkoutCompleted);

    const response = await deliver({ ...completed, data: { object: { ...completed.data.object, client_reference_id: null } } });

    expect(response.status).toBe(200);
    expect(billing.reads).not.toContain(subscriptionId);
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("ignores a subscription update without a workspace and does not read the subscription", async () => {
    const { owner, subscriptionId, event } = await paidWorkspace();
    const updated = event(subscriptionUpdated);

    const response = await deliver({ ...updated, data: { object: { ...updated.data.object, metadata: {} } } });

    expect(response.status).toBe(200);
    expect(billing.reads).not.toContain(subscriptionId);
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("ignores a subscription deletion without a workspace and does not read the subscription", async () => {
    const { owner, subscriptionId, event } = await paidWorkspace();
    const deleted = event(subscriptionDeleted);

    const response = await deliver({ ...deleted, data: { object: { ...deleted.data.object, metadata: {} } } });

    expect(response.status).toBe(200);
    expect(billing.reads).not.toContain(subscriptionId);
    expect((await planOf(owner.cookie)).subscription).toBeNull();
  });

  it("answers 404 without billing configured", async () => {
    const { event } = await paidWorkspace();

    const response = await deliver(event(checkoutCompleted), { to: api });

    expect(response.status).toBe(404);
  });
});
