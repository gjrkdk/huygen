import { createRoute, z } from "@hono/zod-openapi";
import { getWorkspaceSettings, oauthPages, type Database, type Identity } from "@huygen/domain";
import { Hono } from "hono";
import type { ApiEnv } from "../env";
import { createRouter } from "../router";
import { AccessLevel, invalidInput, json, Problem, unauthenticated } from "../schemas";

const authorizePath = "/api/auth/oauth2/authorize";

const signatureParameters = ["sig", "exp", "ba_iat", "ba_pl", "ba_param"];

export function authorizeAgainPath(signedQuery: URLSearchParams) {
  const query = new URLSearchParams(signedQuery);
  for (const parameter of signatureParameters) query.delete(parameter);
  const prompts = (query.get("prompt") ?? "").split(" ").filter((prompt) => prompt && prompt !== "login");
  if (prompts.length) query.set("prompt", prompts.join(" "));
  else query.delete("prompt");
  return `${authorizePath}?${query}`;
}

const oauthPaths = [
  "/api/auth/oauth2/*",
  "/api/auth/jwks",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/*",
  "/.well-known/oauth-authorization-server",
  "/.well-known/oauth-authorization-server/*",
  "/.well-known/openid-configuration",
  "/.well-known/openid-configuration/*",
  "/api/auth/.well-known/*",
];

export function oauthServerRoutes(identity: Identity) {
  return new Hono<ApiEnv>()
    .on(["GET", "HEAD", "POST"], oauthPaths, (c) => identity.handleOAuth(c.req.raw))
    .get(oauthPages.signIn, (c) => {
      const next = authorizeAgainPath(new URL(c.req.url).searchParams);
      return c.redirect(`/sign-in?${new URLSearchParams({ next })}`, 302);
    });
}

const ConnectionRequest = z
  .object({
    app: z.object({
      name: z.string().openapi({ description: "The name the app registered with", example: "Claude" }),
      uri: z.string().nullable().openapi({ description: "The app's own website, when it gave one" }),
    }),
    workspace: z.object({
      name: z.string().nullable().openapi({ description: "The workspace's company name; null when it has none yet" }),
    }),
  })
  .openapi("ConnectionRequest");

const ConnectionDecision = z
  .object({
    query: z.string().min(1).openapi({ description: "The query of the consent page Huygen sent the user to, as it arrived, signed" }),
    allow: z.boolean().openapi({ description: "true to allow the app access to the workspace, false to refuse" }),
    access: AccessLevel.optional().openapi({ description: "How much the app may do; required when allowing" }),
  })
  .openapi("ConnectionDecision");

const describe = createRoute({
  method: "get",
  path: "/v1/oauth/consent",
  summary: "Show which app asks to connect to the workspace",
  request: { query: z.object({ client_id: z.string().min(1) }) },
  responses: {
    200: { description: "The app that asks and the workspace it would reach", content: json(ConnectionRequest) },
    404: { description: "Huygen does not know this app", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const decide = createRoute({
  method: "post",
  path: "/v1/oauth/consent",
  summary: "Allow or refuse an app's request to connect to the workspace",
  description:
    "Allowing gives the app a token for the signed in user and this one workspace, with the chosen access level: with read only it can use the reading tools only. Either way, the answer says where to send the user next: back to the app. A request that has expired or was changed is refused as invalid input on query.",
  request: { body: { content: json(ConnectionDecision), required: true } },
  responses: {
    200: {
      description: "Where to send the user next",
      content: json(z.object({ redirectTo: z.string().openapi({ description: "The app's own address, with the result" }) })),
    },
    ...invalidInput,
    ...unauthenticated,
  },
});

export function consentRoutes(database: Database, identity: Identity) {
  return createRouter()
    .openapi(describe, async (c) => {
      const app = await identity.connectingApp(c.req.raw, c.req.valid("query").client_id);
      const { companyName } = await getWorkspaceSettings(database, c.get("actor"));
      return c.json({ app, workspace: { name: companyName } }, 200);
    })
    .openapi(decide, async (c) => {
      const { query, allow, access } = c.req.valid("json");
      const decision = allow ? { allow, access } : { allow };
      return c.json({ redirectTo: await identity.decideConnection(c.req.raw, c.get("actor"), query, decision) }, 200);
    });
}
