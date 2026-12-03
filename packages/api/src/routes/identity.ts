import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Actor, Identity } from "@huygen/domain";
import type { Context } from "hono";
import type { ApiEnv } from "../env";
import { Problem, unauthenticated } from "../schemas";

const Credentials = z
  .object({
    email: z.email().openapi({ example: "ada@example.com" }),
    password: z.string().min(8).max(128).openapi({ example: "correct horse battery" }),
  })
  .openapi("Credentials");

const Session = z
  .object({
    user: z.object({ id: z.string(), email: z.email() }),
    workspaceId: z.uuid(),
    role: z.enum(["owner", "admin", "member"]),
  })
  .openapi("Session");

const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });

const signUp = createRoute({
  method: "post",
  path: "/v1/sign-up",
  summary: "Create an account and its workspace, and sign in",
  request: { body: { content: json(Credentials), required: true } },
  responses: {
    201: { description: "Signed up and signed in; the session cookie is set", content: json(Session) },
    422: { description: "The email address already has an account", content: json(Problem) },
  },
});

const signIn = createRoute({
  method: "post",
  path: "/v1/sign-in",
  summary: "Sign in with email address and password",
  request: { body: { content: json(Credentials), required: true } },
  responses: {
    200: { description: "Signed in; the session cookie is set", content: json(Session) },
    401: { description: "The email address or password is wrong", content: json(Problem) },
  },
});

const signOut = createRoute({
  method: "post",
  path: "/v1/sign-out",
  summary: "End the current session",
  responses: { 204: { description: "Signed out; the session cookie is cleared" }, ...unauthenticated },
});

const currentSession = createRoute({
  method: "get",
  path: "/v1/session",
  summary: "Show who is signed in, and in which workspace",
  responses: { 200: { description: "The current session", content: json(Session) }, ...unauthenticated },
});

function session({ userId, email, workspaceId, role }: Actor) {
  return { user: { id: userId, email }, workspaceId, role };
}

function setCookies(c: Context, cookies: string[]) {
  for (const cookie of cookies) c.header("set-cookie", cookie, { append: true });
}

export function identityRoutes(identity: Identity) {
  return new OpenAPIHono<ApiEnv>()
    .openapi(signUp, async (c) => {
      const { actor, sessionCookies } = await identity.signUp(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json(session(actor), 201);
    })
    .openapi(signIn, async (c) => {
      const { actor, sessionCookies } = await identity.signIn(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json(session(actor), 200);
    })
    .openapi(signOut, async (c) => {
      const { sessionCookies } = await identity.signOut(c.req.raw.headers);
      setCookies(c, sessionCookies);
      return c.body(null, 204);
    })
    .openapi(currentSession, (c) => c.json(session(c.get("actor")), 200));
}
