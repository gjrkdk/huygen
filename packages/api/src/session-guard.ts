import { signInProviders, type Identity } from "@huygen/domain";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { clientHeader } from "./client";
import type { ApiEnv } from "./env";

const providerPaths = signInProviders.map((provider) => `\\/${provider}`).join("|");

const openToVisitors = [
  new RegExp(`^\\/v1\\/sign-up(${providerPaths})?$`),
  new RegExp(`^\\/v1\\/sign-in(${providerPaths}|\\/providers)?$`),
  /^\/v1\/password-reset(\/[^/]+)?$/,
  /^\/v1\/email-confirmation(\/[^/]+)?$/,
  new RegExp(`^\\/v1\\/invitations\\/[^/]+(\\/sign-up|\\/sign-in|${providerPaths})?$`),
];

const openToMachines = /^\/v1\/agent-events$/;

const openWithoutWorkspace = [
  ["GET", /^\/v1\/session$/],
  ["POST", /^\/v1\/sign-out$/],
  ["GET", /^\/v1\/account\/deletion$/],
  ["DELETE", /^\/v1\/account$/],
  ["POST", /^\/v1\/workspaces$/],
  ["POST", /^\/v1\/invitations\/[^/]+\/accept$/],
] as const;

function authenticatesItself(method: string, path: string) {
  return (
    openToMachines.test(path) ||
    openToVisitors.some((pattern) => pattern.test(path)) ||
    openWithoutWorkspace.some(([allowed, pattern]) => allowed === method && pattern.test(path))
  );
}

export function channelOf(c: Context) {
  return { source: c.req.header(clientHeader) === "web" ? "web" : "api" } as const;
}

export function sessionGuard(identity: Identity) {
  return createMiddleware<ApiEnv>(async (c, next) => {
    if (!authenticatesItself(c.req.method, c.req.path)) {
      const actor = await identity.authenticate(c.req.raw.headers);
      c.set("actor", { ...actor, channel: channelOf(c) });
    }
    await next();
  });
}
