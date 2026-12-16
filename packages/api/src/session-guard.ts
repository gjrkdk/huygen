import type { Identity } from "@huygen/domain";
import { createMiddleware } from "hono/factory";
import { clientHeader } from "./client";
import type { ApiEnv } from "./env";

const openToVisitors = [/^\/v1\/sign-up$/, /^\/v1\/sign-in$/, /^\/v1\/invitations\/[^/]+(\/sign-up|\/sign-in)?$/];

function isOpenToVisitors(path: string) {
  return openToVisitors.some((pattern) => pattern.test(path));
}

export function sessionGuard(identity: Identity) {
  return createMiddleware<ApiEnv>(async (c, next) => {
    if (!isOpenToVisitors(c.req.path)) {
      const actor = await identity.authenticate(c.req.raw.headers);
      const source = c.req.header(clientHeader) === "web" ? "web" : "api";
      c.set("actor", { ...actor, channel: { source } });
    }
    await next();
  });
}
