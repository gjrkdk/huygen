import type { MiddlewareHandler } from "hono";
import { rateLimit } from "./rate-limit";

const windowMilliseconds = 60 * 60 * 1000;

export const signUpLimitMessage = "Too many sign up attempts from this address. Try again later.";

export function clientAddressOf(headers: Headers) {
  const forwarded = headers.get("x-forwarded-for")?.split(",");
  return forwarded?.at(-1)?.trim() || undefined;
}

export function signUpLimit(attemptsPerWindow: number, now?: () => number): MiddlewareHandler {
  const secondsToWait = rateLimit({ attempts: attemptsPerWindow, windowMilliseconds, now });

  return async (c, next) => {
    if (c.req.method !== "POST") return next();
    const address = clientAddressOf(c.req.raw.headers);
    if (!address) return next();
    const retryAfter = secondsToWait(address);
    if (retryAfter !== null) return c.json({ error: signUpLimitMessage }, 429, { "retry-after": String(retryAfter) });
    return next();
  };
}
