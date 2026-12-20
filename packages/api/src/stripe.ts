import { createHmac, timingSafeEqual } from "node:crypto";
import { billingIntervals, hasEnded, subscriptionStatuses, type BillingInterval, type BillingPort, type CheckoutRequest, type Subscription } from "@huygen/domain";
import { z } from "zod";
import { stripeConfigurationFrom, type StripeConfiguration } from "./stripe-configuration";

const officialBaseUrl = "https://api.stripe.com";
const timeoutMilliseconds = 30_000;
const signatureToleranceSeconds = 300;

export interface StripeOptions {
  baseUrl?: string | undefined;
  fetch?: typeof fetch;
}

export class StripeRefused extends Error {
  constructor(request: string, status: number, reason: string) {
    super(`Stripe refused ${request} with status ${status}: ${reason}`);
  }
}

const uuid = z.uuid();

const StripeSubscriptionState = z.object({
  status: z.enum(subscriptionStatuses),
  items: z.object({ data: z.array(z.object({ id: z.string().min(1) })) }),
});

const StripeSubscription = z.object({
  id: z.string().min(1),
  customer: z.union([z.string().min(1), z.object({ id: z.string().min(1) })]),
  status: z.enum(subscriptionStatuses),
  currency: z.string().length(3),
  current_period_end: z.number().int().optional(),
  cancel_at: z.number().int().nullish(),
  cancel_at_period_end: z.boolean().default(false),
  metadata: z.record(z.string(), z.string()).default({}),
  items: z.object({
    data: z.tuple(
      [
        z.object({
          quantity: z.number().int().nonnegative(),
          current_period_end: z.number().int().optional(),
          price: z.object({
            currency: z.string().length(3),
            unit_amount: z.number().int().nullable(),
            currency_options: z.record(z.string(), z.object({ unit_amount: z.number().int().nullable() })).nullish(),
            recurring: z.object({ interval: z.enum(billingIntervals) }),
          }),
        }),
      ],
      z.unknown(),
    ),
  }),
});

function amountIn(currency: string, price: z.infer<typeof StripeSubscription>["items"]["data"][0]["price"]) {
  if (price.currency === currency) return price.unit_amount;
  return price.currency_options?.[currency]?.unit_amount ?? null;
}

export function subscriptionFromStripe(object: unknown): Subscription {
  const subscription = StripeSubscription.parse(object);
  const [item] = subscription.items.data;
  const periodEnd = item.current_period_end ?? subscription.current_period_end;
  if (periodEnd === undefined) throw new Error(`Subscription ${subscription.id} has no current period end.`);
  const amount = amountIn(subscription.currency, item.price);
  const cancelAt = subscription.cancel_at ?? (subscription.cancel_at_period_end ? periodEnd : null);
  const workspaceId = subscription.metadata.workspace_id;
  return {
    id: subscription.id,
    customerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id,
    workspaceId: workspaceId !== undefined && uuid.safeParse(workspaceId).success ? workspaceId : null,
    status: subscription.status,
    interval: item.price.recurring.interval,
    quantity: item.quantity,
    currentPeriodEnd: new Date(periodEnd * 1000),
    cancelAt: cancelAt === null ? null : new Date(cancelAt * 1000),
    pricePerMember: amount === null ? null : { amount, currency: subscription.currency.toUpperCase() },
  };
}

function checkoutForm(request: CheckoutRequest, price: string) {
  const form = new URLSearchParams({
    mode: "subscription",
    "managed_payments[enabled]": "true",
    "line_items[0][price]": price,
    "line_items[0][quantity]": String(request.quantity),
    client_reference_id: request.workspaceId,
    "subscription_data[metadata][workspace_id]": request.workspaceId,
    success_url: request.successUrl,
    cancel_url: request.cancelUrl,
  });
  if (request.customerId === null) form.set("customer_email", request.customerEmail);
  else form.set("customer", request.customerId);
  if (request.trialEnd !== null) form.set("subscription_data[trial_end]", String(Math.floor(request.trialEnd.getTime() / 1000)));
  return form;
}

function subscriptionPath(subscriptionId: string) {
  return `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`;
}

export function stripeBilling(
  { secretKey, priceMonthly, priceYearly }: StripeConfiguration,
  { baseUrl = officialBaseUrl, fetch: fetchImplementation = fetch }: StripeOptions = {},
): BillingPort {
  const prices: Record<BillingInterval, string> = { month: priceMonthly, year: priceYearly };

  async function call(method: "GET" | "POST" | "DELETE", path: string, form?: URLSearchParams): Promise<unknown> {
    const response = await fetchImplementation(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        ...(form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }),
      },
      ...(form === undefined ? {} : { body: form.toString() }),
      signal: AbortSignal.timeout(timeoutMilliseconds),
    });
    const answer = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!response.ok) throw new StripeRefused(`${method} ${path}`, response.status, answer.error?.message ?? "no reason given");
    return answer;
  }

  async function stateOf(subscriptionId: string) {
    return StripeSubscriptionState.parse(await call("GET", subscriptionPath(subscriptionId)));
  }

  return {
    async startCheckout(request) {
      const session = (await call("POST", "/v1/checkout/sessions", checkoutForm(request, prices[request.interval]))) as { url?: string };
      if (!session.url) throw new Error("Stripe created a Checkout Session without a URL.");
      return { url: session.url };
    },
    async openPortal({ customerId, returnUrl }) {
      const form = new URLSearchParams({ customer: customerId, return_url: returnUrl });
      const session = (await call("POST", "/v1/billing_portal/sessions", form)) as { url?: string };
      if (!session.url) throw new Error("Stripe created a customer portal session without a URL.");
      return { url: session.url };
    },
    async readSubscription(subscriptionId) {
      const path = `${subscriptionPath(subscriptionId)}?expand[]=items.data.price.currency_options`;
      return subscriptionFromStripe(await call("GET", path));
    },
    async changeQuantity(subscriptionId, quantity) {
      const items = (await stateOf(subscriptionId)).items.data;
      const [item] = items;
      if (items.length !== 1 || !item) throw new Error(`Subscription ${subscriptionId} has ${items.length} items; Huygen sells one price per member.`);
      const form = new URLSearchParams({ quantity: String(quantity), proration_behavior: "create_prorations" });
      await call("POST", `/v1/subscription_items/${encodeURIComponent(item.id)}`, form);
    },
    async cancelSubscription(subscriptionId) {
      if (hasEnded((await stateOf(subscriptionId)).status)) return;
      await call("DELETE", subscriptionPath(subscriptionId));
    },
  };
}

export function stripeBillingFrom(environment: Readonly<Record<string, string | undefined>>, fetchImplementation: typeof fetch = fetch) {
  const configuration = stripeConfigurationFrom(environment);
  if (configuration === null) return null;
  return stripeBilling(configuration, { baseUrl: environment.STRIPE_URL?.trim() || undefined, fetch: fetchImplementation });
}

export function stripeSignatureIsValid(secret: string, rawBody: Uint8Array, header: string | undefined, now = new Date()) {
  if (!header) return false;
  const entries = header.split(",").map((entry) => entry.trim().split("="));
  const timestamp = Number(entries.find(([key]) => key === "t")?.[1]);
  if (!Number.isInteger(timestamp) || Math.abs(now.getTime() / 1000 - timestamp) > signatureToleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
  return entries
    .filter(([key]) => key === "v1")
    .some(([, signature]) => {
      const received = Buffer.from(signature ?? "", "hex");
      return received.length === expected.length && timingSafeEqual(received, expected);
    });
}
