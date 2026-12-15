import type { Identity } from "@huygen/domain";
import { createMiddleware } from "hono/factory";
import { clientHeader } from "./client";
import type { ApiEnv } from "./env";

const openToVisitors = new Set(["/v1/sign-up", "/v1/sign-in"]);

export function sessionGuard(identity: Identity) {
  return createMiddleware<ApiEnv>(async (c, next) => {
    if (!openToVisitors.has(c.req.path)) {
      const actor = await identity.authenticate(c.req.raw.headers);
      const source = c.req.header(clientHeader) === "web" ? "web" : "api";
      c.set("actor", { ...actor, channel: { source } });
    }
    await next();
  });
}
