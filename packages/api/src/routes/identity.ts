import { createRoute, z } from "@hono/zod-openapi";
import { roles, type Identity, type Session as CurrentSession } from "@huygen/domain";
import type { Context } from "hono";
import { browserLanguageOf } from "../browser-language";
import { createRouter } from "../router";
import { invalidInput, json, Problem, signInRequired, signUpLimited } from "../schemas";

const Credentials = z
  .object({
    email: z.email().openapi({ example: "ada@example.com" }),
    password: z.string().min(8).max(128).openapi({ example: "correct horse battery" }),
  })
  .openapi("Credentials");

export const AgreedToTerms = z
  .boolean()
  .optional()
  .openapi({ description: "Under HOSTED=true, true to agree to the terms and the privacy statement; sign up is refused without it" });

const NewAccount = Credentials.extend({
  name: z.string().openapi({ description: "The name the team, the time list and invoices show", example: "Ada Lovelace" }),
  agreedToTerms: AgreedToTerms,
}).openapi("NewAccount");

export const Session = z
  .object({
    user: z.object({ id: z.string(), email: z.email() }),
    workspaceId: z.uuid().nullable().openapi({ description: "null when the user is no longer in any workspace" }),
    role: z.enum(roles).nullable().openapi({ description: "The user's role in the workspace; null without a workspace" }),
  })
  .openapi("Session");

const SignUpState = z
  .object({
    open: z.boolean().openapi({ description: "false when this server takes new accounts through an invitation only" }),
  })
  .openapi("SignUpState");

const signUpState = createRoute({
  method: "get",
  path: "/v1/sign-up",
  summary: "Show whether an account can sign up by itself",
  description:
    "Under SIGN_UP=first only the first account on the server signs up by itself; under SIGN_UP=open anyone can. Signing up through an invitation works either way.",
  responses: { 200: { description: "Whether sign up is open", content: json(SignUpState) } },
});

export const EmailConfirmationSent = z
  .object({ message: z.string().openapi({ description: "What the person who signed up does next" }) })
  .openapi("EmailConfirmationSent");

const signUp = createRoute({
  method: "post",
  path: "/v1/sign-up",
  summary: "Create an account and its workspace, and sign in",
  description:
    "Under SIGN_UP=open the account confirms its email address first: instead of signing in, Huygen emails a link that works for 24 hours, in the language of the Accept-Language header (English, Dutch, German or French; English otherwise). Following it signs in.",
  request: { body: { content: json(NewAccount), required: true } },
  responses: {
    201: { description: "Signed up and signed in; the session cookie is set", content: json(Session) },
    202: { description: "Signed up under SIGN_UP=open; the link to confirm the email address is sent", content: json(EmailConfirmationSent) },
    ...invalidInput,
    403: { description: "Sign up is closed on this server; an invitation is needed", content: json(Problem) },
    ...signUpLimited,
  },
});

const signIn = createRoute({
  method: "post",
  path: "/v1/sign-in",
  summary: "Sign in with email address and password",
  request: { body: { content: json(Credentials), required: true } },
  responses: {
    200: {
      description: "Signed in; the session cookie is set. A user who is no longer in any workspace gets a session without one.",
      content: json(Session),
    },
    ...invalidInput,
    401: { description: "The email address or password is wrong", content: json(Problem) },
    403: { description: "The email address is not confirmed yet; the link can be sent again", content: json(Problem) },
  },
});

const signOut = createRoute({
  method: "post",
  path: "/v1/sign-out",
  summary: "End the current session",
  responses: { 204: { description: "Signed out; the session cookie is cleared" }, ...signInRequired },
});

const currentSession = createRoute({
  method: "get",
  path: "/v1/session",
  summary: "Show who is signed in, and in which workspace",
  description: "Answers a user who is no longer in any workspace too, with a null workspace; every other endpoint refuses them with 403.",
  responses: { 200: { description: "The current session", content: json(Session) }, ...signInRequired },
});

export function session({ userId, email, workspaceId, role }: CurrentSession) {
  return { user: { id: userId, email }, workspaceId, role };
}

export function setCookies(c: Context, cookies: string[]) {
  for (const cookie of cookies) c.header("set-cookie", cookie, { append: true });
}

export function identityRoutes(identity: Identity) {
  return createRouter()
    .openapi(signUpState, async (c) => c.json({ open: await identity.signUpIsOpen() }, 200))
    .openapi(signUp, async (c) => {
      if (identity.confirmsEmailAddresses()) {
        const sending = { language: browserLanguageOf(c.req.header("accept-language")) };
        return c.json(await identity.signUpAndSendConfirmation(c.req.valid("json"), sending), 202);
      }
      const { actor, sessionCookies } = await identity.signUp(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json(session(actor), 201);
    })
    .openapi(signIn, async (c) => {
      const { session: signedIn, sessionCookies } = await identity.signIn(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json(session(signedIn), 200);
    })
    .openapi(signOut, async (c) => {
      const { sessionCookies } = await identity.signOut(c.req.raw.headers);
      setCookies(c, sessionCookies);
      return c.body(null, 204);
    })
    .openapi(currentSession, async (c) => c.json(session(await identity.session(c.req.raw.headers)), 200));
}
