import { keepSubscription, type BillingPort, type Database } from "@huygen/domain";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env";
import { stripeSignatureIsValid } from "../stripe";
import { jsonOf } from "../raw-json";

const StripeEvent = z.object({ id: z.string().min(1), type: z.string(), data: z.object({ object: z.unknown() }) });

const CompletedCheckout = z.object({ mode: z.literal("subscription"), subscription: z.string().min(1), client_reference_id: z.uuid() });

const ChangedSubscription = z.object({ id: z.string().min(1), metadata: z.object({ workspace_id: z.uuid() }) });

const FailedInvoicePayment = z.object({
  parent: z.object({
    subscription_details: z.object({ subscription: z.string().min(1), metadata: z.object({ workspace_id: z.uuid() }) }),
  }),
});

const subscriptionEvents = new Set(["customer.subscription.updated", "customer.subscription.deleted"]);

function subscriptionOf({ type, data }: z.infer<typeof StripeEvent>) {
  if (type === "checkout.session.completed") {
    const checkout = CompletedCheckout.safeParse(data.object).data;
    return checkout && { subscriptionId: checkout.subscription, workspaceId: checkout.client_reference_id };
  }
  if (subscriptionEvents.has(type)) {
    const subscription = ChangedSubscription.safeParse(data.object).data;
    return subscription && { subscriptionId: subscription.id, workspaceId: subscription.metadata.workspace_id };
  }
  if (type === "invoice.payment_failed") {
    const invoice = FailedInvoicePayment.safeParse(data.object).data;
    const details = invoice?.parent.subscription_details;
    return details && { subscriptionId: details.subscription, workspaceId: details.metadata.workspace_id };
  }
  return undefined;
}

export function stripeWebhookRoutes(database: Database, billing: BillingPort | null, secret: string | null) {
  const routes = new Hono<ApiEnv>();
  if (billing === null || secret === null) return routes;
  return routes.post("/webhooks/stripe", async (c) => {
    const rawBody = new Uint8Array(await c.req.arrayBuffer());
    if (!stripeSignatureIsValid(secret, rawBody, c.req.header("stripe-signature"))) {
      return c.json({ error: "The signature of this call is not valid." }, 400);
    }
    const event = StripeEvent.safeParse(jsonOf(rawBody));
    if (!event.success) return c.json({ error: "The event is not one Huygen knows." }, 400);
    const subscription = subscriptionOf(event.data);
    if (subscription !== undefined) await keepSubscription(database, billing, { eventId: event.data.id, ...subscription });
    return c.json({ received: true }, 200);
  });
}
