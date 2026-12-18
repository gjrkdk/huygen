import type { MiddlewareHandler } from "hono";

const attemptsPerWindow = 5;
const windowMilliseconds = 60 * 60 * 1000;

export const signUpLimitMessage = "Too many sign up attempts from this address. Try again later.";

export function clientAddressOf(headers: Headers) {
  const forwarded = headers.get("x-forwarded-for")?.split(",");
  return forwarded?.at(-1)?.trim() || undefined;
}

export function signUpLimit(now: () => number = Date.now): MiddlewareHandler {
  const windows = new Map<string, { startedAt: number; attempts: number }>();

  return async (c, next) => {
    if (c.req.method !== "POST") return next();
    const address = clientAddressOf(c.req.raw.headers);
    if (!address) return next();
    const moment = now();
    for (const [known, { startedAt }] of windows) if (moment - startedAt >= windowMilliseconds) windows.delete(known);
    const current = windows.get(address) ?? { startedAt: moment, attempts: 0 };
    if (current.attempts >= attemptsPerWindow) {
      const retryAfter = Math.ceil((current.startedAt + windowMilliseconds - moment) / 1000);
      return c.json({ error: signUpLimitMessage }, 429, { "retry-after": String(retryAfter) });
    }
    windows.set(address, { ...current, attempts: current.attempts + 1 });
    return next();
  };
}
