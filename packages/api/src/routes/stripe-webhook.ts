import { keepSubscription, type BillingPort, type Database } from "@huygen/domain";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env";
import { stripeSignatureIsValid } from "../stripe";

const StripeEvent = z.object({ id: z.string().min(1), type: z.string(), data: z.object({ object: z.unknown() }) });

const CompletedCheckout = z.object({ mode: z.literal("subscription"), subscription: z.string().min(1) });

const ChangedSubscription = z.object({ id: z.string().min(1) });

const subscriptionEvents = new Set(["customer.subscription.updated", "customer.subscription.deleted"]);

function jsonOf(rawBody: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return undefined;
  }
}

function subscriptionIdOf({ type, data }: z.infer<typeof StripeEvent>) {
  if (type === "checkout.session.completed") return CompletedCheckout.safeParse(data.object).data?.subscription;
  if (subscriptionEvents.has(type)) return ChangedSubscription.safeParse(data.object).data?.id;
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
    const subscriptionId = subscriptionIdOf(event.data);
    if (subscriptionId !== undefined) await keepSubscription(database, billing, { eventId: event.data.id, subscriptionId });
    return c.json({ received: true }, 200);
  });
}
