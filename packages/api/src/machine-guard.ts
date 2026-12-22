import { machineOfToken, UnknownMachineToken, type Database } from "@huygen/domain";
import { createMiddleware } from "hono/factory";
import type { ApiEnv } from "./env";
import { rateLimit } from "./rate-limit";

export const defaultAgentEventsPerMinute = 120;

const windowMilliseconds = 60 * 1000;

function bearerTokenOf(authorization: string | undefined) {
  const token = /^Bearer +(\S+)$/i.exec(authorization ?? "")?.[1];
  if (!token) throw new UnknownMachineToken();
  return token;
}

export function machineGuard(database: Database, eventsPerMinute: number) {
  const secondsToWait = rateLimit({ attempts: eventsPerMinute, windowMilliseconds });

  return createMiddleware<ApiEnv>(async (c, next) => {
    const machine = await machineOfToken(database, bearerTokenOf(c.req.header("authorization")));
    const retryAfter = secondsToWait(machine.id);
    if (retryAfter !== null) return c.json({ error: "This machine reports too much. Try again later." }, 429, { "retry-after": String(retryAfter) });
    c.set("machine", machine);
    return next();
  });
}
