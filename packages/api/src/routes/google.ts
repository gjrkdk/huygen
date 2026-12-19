import { createRoute, z } from "@hono/zod-openapi";
import { googleCallbackPath, signInMethods, signInProviders, type Identity } from "@huygen/domain";
import { Hono } from "hono";
import type { ApiEnv } from "../env";
import { createRouter } from "../router";
import { invalidInput, json, Problem, signUpLimited, unauthenticated } from "../schemas";
import { AgreedToTerms, setCookies } from "./identity";

const Providers = z
  .array(z.enum(signInProviders))
  .openapi({ description: "The providers people can sign up and sign in with on this server; Google only when its keys are set" });

const ProviderRedirect = z
  .object({
    redirectTo: z.string().openapi({ description: "Where to send the user: the provider's own page to sign in and allow Huygen" }),
  })
  .openapi("ProviderRedirect");

const next = z
  .string()
  .optional()
  .openapi({ description: "The path on this server to return to after signing in; another site is ignored", example: "/invoices" });

const GoogleSignUp = z.object({ agreedToTerms: AgreedToTerms, next }).openapi("GoogleSignUp");

const GoogleSignIn = z.object({ next }).openapi("GoogleSignIn");

const GoogleInvitedSignUp = z.object({ agreedToTerms: AgreedToTerms }).openapi("GoogleInvitedSignUp");

const notSetUp = { 404: { description: "Signing in with Google is not set up on this server", content: json(Problem) } };

const redirected = {
  200: {
    description:
      "Where to send the user to sign in at Google; the cookie that ties the answer to this request is set. Google sends the user back to /api/auth/callback/google, which signs in and redirects to the path asked for, or on a problem to the page that started it with an error code.",
    content: json(ProviderRedirect),
  },
};

const providers = createRoute({
  method: "get",
  path: "/v1/sign-in/providers",
  summary: "List the providers people can sign in with besides a password",
  responses: { 200: { description: "The providers that are on", content: json(z.object({ providers: Providers }).openapi("SignInProviders")) } },
});

const googleSignUp = createRoute({
  method: "post",
  path: "/v1/sign-up/google",
  summary: "Start signing up with Google",
  description:
    "Asks Google only for the profile and the email address, which counts as confirmed. Follows the rules of signing up: under HOSTED=true the terms are agreed to first, the sign up limit applies, and under SIGN_UP=first only the first account signs up this way. A Google account whose address already has an account signs in to it instead.",
  request: { body: { content: json(GoogleSignUp), required: true } },
  responses: {
    ...redirected,
    ...invalidInput,
    403: { description: "Sign up is closed on this server; an invitation is needed", content: json(Problem) },
    ...notSetUp,
    ...signUpLimited,
  },
});

const googleSignIn = createRoute({
  method: "post",
  path: "/v1/sign-in/google",
  summary: "Start signing in with Google",
  description:
    "Signs in the account the Google account is linked to, or links it to the account with the same confirmed email address. An address without an account is not signed up: the user comes back with the error signup_disabled.",
  request: { body: { content: json(GoogleSignIn), required: true } },
  responses: { ...redirected, ...invalidInput, ...notSetUp },
});

const googleInvitedSignUp = createRoute({
  method: "post",
  path: "/v1/invitations/{token}/google",
  summary: "Start accepting an invitation with Google",
  description:
    "A new account joins the workspace when its Google address is the invited address; otherwise it comes back with the error invitation_for_another_address. An existing account signs in and comes back to the invitation to accept it.",
  request: { params: z.object({ token: z.string() }), body: { content: json(GoogleInvitedSignUp), required: true } },
  responses: {
    ...redirected,
    ...invalidInput,
    404: { description: "The invitation does not exist, or Google is not set up on this server", content: json(Problem) },
    410: { description: "The invitation was used, revoked or has expired", content: json(Problem) },
    ...signUpLimited,
  },
});

const SignInMethods = z
  .object({
    methods: z.array(z.enum(signInMethods)).openapi({ description: "The ways the signed in user can sign in" }),
    providers: Providers,
  })
  .openapi("SignInMethods");

const listMethods = createRoute({
  method: "get",
  path: "/v1/profile/sign-in-methods",
  summary: "List the ways the signed in user can sign in",
  responses: { 200: { description: "The sign in methods", content: json(SignInMethods) }, ...unauthenticated },
});

const linkGoogle = createRoute({
  method: "post",
  path: "/v1/profile/sign-in-methods/google",
  summary: "Start linking Google to the signed in user",
  description:
    "Only a Google account with the user's own email address links; another comes back to /profile with the error email_does_not_match.",
  responses: { ...redirected, ...unauthenticated, ...notSetUp },
});

const unlinkGoogle = createRoute({
  method: "delete",
  path: "/v1/profile/sign-in-methods/google",
  summary: "Unlink Google from the signed in user",
  responses: {
    204: { description: "Google is no longer a way to sign in" },
    409: { description: "Google is the only way the user signs in; set a password through the password reset first", content: json(Problem) },
    ...unauthenticated,
  },
});

export function googleCallbackRoutes(identity: Identity) {
  return new Hono<ApiEnv>().get(googleCallbackPath, (c) => identity.handleGoogleCallback(c.req.raw));
}

export function googleRoutes(identity: Identity) {
  return createRouter()
    .openapi(providers, (c) => c.json({ providers: identity.signInProviders() }, 200))
    .openapi(googleSignUp, async (c) => {
      const { redirectTo, sessionCookies } = await identity.startGoogleSignUp(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json({ redirectTo }, 200);
    })
    .openapi(googleSignIn, async (c) => {
      const { redirectTo, sessionCookies } = await identity.startGoogleSignIn(c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json({ redirectTo }, 200);
    })
    .openapi(googleInvitedSignUp, async (c) => {
      const { redirectTo, sessionCookies } = await identity.startGoogleThroughInvitation(c.req.valid("param").token, c.req.valid("json"));
      setCookies(c, sessionCookies);
      return c.json({ redirectTo }, 200);
    })
    .openapi(listMethods, async (c) =>
      c.json({ methods: await identity.signInMethods(c.req.raw.headers), providers: identity.signInProviders() }, 200),
    )
    .openapi(linkGoogle, async (c) => {
      const { redirectTo, sessionCookies } = await identity.startLinkingGoogle(c.req.raw.headers);
      setCookies(c, sessionCookies);
      return c.json({ redirectTo }, 200);
    })
    .openapi(unlinkGoogle, async (c) => {
      await identity.unlinkGoogle(c.req.raw.headers);
      return c.body(null, 204);
    });
}
