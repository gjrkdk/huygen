import type { Identity } from "@huygen/domain";
import { createMiddleware } from "hono/factory";
import { clientHeader } from "./client";
import type { ApiEnv } from "./env";

const openToVisitors = [/^\/v1\/sign-up$/, /^\/v1\/sign-in$/, /^\/v1\/password-reset(\/[^/]+)?$/, /^\/v1\/email-confirmation(\/[^/]+)?$/, /^\/v1\/invitations\/[^/]+(\/sign-up|\/sign-in)?$/];

const openWithoutWorkspace = [
  ["GET", /^\/v1\/session$/],
  ["POST", /^\/v1\/sign-out$/],
  ["POST", /^\/v1\/workspaces$/],
  ["POST", /^\/v1\/invitations\/[^/]+\/accept$/],
] as const;

function authenticatesItself(method: string, path: string) {
  return (
    openToVisitors.some((pattern) => pattern.test(path)) ||
    openWithoutWorkspace.some(([allowed, pattern]) => allowed === method && pattern.test(path))
  );
}

export function sessionGuard(identity: Identity) {
  return createMiddleware<ApiEnv>(async (c, next) => {
    if (!authenticatesItself(c.req.method, c.req.path)) {
      const actor = await identity.authenticate(c.req.raw.headers);
      const source = c.req.header(clientHeader) === "web" ? "web" : "api";
      c.set("actor", { ...actor, channel: { source } });
    }
    await next();
  });
}
