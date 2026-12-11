import { refreshPeppolVerification, type Database, type PeppolTransport } from "@huygen/domain";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env";
import { recommandSignatureIsValid } from "../recommand";

const RecommandEvent = z.object({ eventType: z.string() });

const VerificationEvent = z.object({ eventType: z.literal("company.verification"), companyId: z.string().min(1) });

function jsonOf(rawBody: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return undefined;
  }
}

export function recommandWebhookRoutes(database: Database, transport: PeppolTransport | null, secret: string | null) {
  const routes = new Hono<ApiEnv>();
  if (transport === null || secret === null) return routes;
  return routes.post("/webhooks/recommand", async (c) => {
    const rawBody = new Uint8Array(await c.req.arrayBuffer());
    if (!recommandSignatureIsValid(secret, rawBody, c.req.header("x-signature"))) {
      return c.json({ error: "The signature of this call is not valid." }, 401);
    }
    const event = jsonOf(rawBody);
    if (!RecommandEvent.safeParse(event).success) return c.json({ error: "The event is not one Huygen knows." }, 400);
    const verification = VerificationEvent.safeParse(event);
    if (verification.success) await refreshPeppolVerification(database, verification.data.companyId, transport);
    return c.json({ received: true }, 200);
  });
}
