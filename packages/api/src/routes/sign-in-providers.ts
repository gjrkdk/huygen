import { createRoute, z } from "@hono/zod-openapi";
import { providerCallbackPath, signInMethods, signInProviders, type Identity } from "@huygen/domain";
import { Hono, type Context } from "hono";
import type { ApiEnv } from "../env";
import { createRouter } from "../router";
import { invalidInput, json, Problem, signUpLimited, unauthenticated } from "../schemas";
import { AgreedToTerms, setCookies } from "./identity";

const Providers = z
  .array(z.enum(signInProviders))
  .openapi({ description: "The providers people can sign up and sign in with on this server; each only when its keys are set" });

const provider = z.enum(signInProviders).openapi({ param: { name: "provider", in: "path" }, example: "google" });

export const ProviderRedirect = z
  .object({
    redirectTo: z.string().openapi({ description: "Where to send the user: the provider's own page to sign in and allow Huygen" }),
  })
  .openapi("ProviderRedirect");

const next = z
  .string()
  .optional()
  .openapi({ description: "The path on this server to return to after signing in; another site is ignored", example: "/invoices" });

const ProviderSignUp = z.object({ agreedToTerms: AgreedToTerms, next }).openapi("ProviderSignUp");

const ProviderSignIn = z.object({ next }).openapi("ProviderSignIn");

const ProviderInvitedSignUp = z.object({ agreedToTerms: AgreedToTerms }).openapi("ProviderInvitedSignUp");

const notSetUp = { 404: { description: "Signing in with this provider is not set up on this server", content: json(Problem) } };

const redirected = {
  200: {
    description:
      "Where to send the user to sign in at the provider; the cookie that ties the answer to this request is set. The provider sends the user back to /api/auth/callback/{provider}, which signs in and redirects to the path asked for, or on a problem to the page that started it with the provider and an error code.",
    content: json(ProviderRedirect),
  },
};

const notLinkedByAddress =
  "A Microsoft or GitHub account is never linked to an existing account by its email address, because neither proves that the person controls the existing account (some Microsoft tenants let an admin set any address): the user comes back with the error account_not_linked and links the provider from the profile while signed in.";

const verifiedAtGitHub =
  "GitHub signs up only with the address GitHub reports as verified; without one the user comes back with the error email_not_verified.";

const providers = createRoute({
  method: "get",
  path: "/v1/sign-in/providers",
  summary: "List the providers people can sign in with besides a password",
  responses: { 200: { description: "The providers that are on", content: json(z.object({ providers: Providers }).openapi("SignInProviders")) } },
});

const providerSignUp = createRoute({
  method: "post",
  path: "/v1/sign-up/{provider}",
  summary: "Start signing up with Google, Microsoft or GitHub",
  description: `Asks the provider only for the profile and the email address, which counts as confirmed. Follows the rules of signing up: under HOSTED=true the terms are agreed to first, the sign up limit applies, and under SIGN_UP=first only the first account signs up this way. A Google account whose address already has an account signs in to it instead. ${notLinkedByAddress} ${verifiedAtGitHub}`,
  request: { params: z.object({ provider }), body: { content: json(ProviderSignUp), required: true } },
  responses: {
    ...redirected,
    ...invalidInput,
    403: { description: "Sign up is closed on this server; an invitation is needed", content: json(Problem) },
    ...notSetUp,
    ...signUpLimited,
  },
});

const providerSignIn = createRoute({
  method: "post",
  path: "/v1/sign-in/{provider}",
  summary: "Start signing in with Google, Microsoft or GitHub",
  description: `Signs in the account the provider's account is linked to. A Google account is linked to the account with the same confirmed email address. ${notLinkedByAddress} An address without an account is not signed up: the user comes back with the error signup_disabled.`,
  request: { params: z.object({ provider }), body: { content: json(ProviderSignIn), required: true } },
  responses: { ...redirected, ...invalidInput, ...notSetUp },
});

const providerInvitedSignUp = createRoute({
  method: "post",
  path: "/v1/invitations/{token}/{provider}",
  summary: "Start accepting an invitation with Google, Microsoft or GitHub",
  description:
    `A new account joins the workspace when the provider's address is the invited address; otherwise it comes back with the error invitation_for_another_address. An existing account linked to the provider signs in and comes back to the invitation to accept it. ${verifiedAtGitHub}`,
  request: { params: z.object({ token: z.string(), provider }), body: { content: json(ProviderInvitedSignUp), required: true } },
  responses: {
    ...redirected,
    ...invalidInput,
    404: { description: "The invitation does not exist, or the provider is not set up on this server", content: json(Problem) },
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

const linkProvider = createRoute({
  method: "post",
  path: "/v1/profile/sign-in-methods/{provider}",
  summary: "Start linking Google, Microsoft or GitHub to the signed in user",
  description:
    "Links the account the user signs in to at the provider, also when its email address differs from the user's, because the signed in user proves control of both; the address of the Huygen account does not change. An account of the provider that is linked to another Huygen account comes back to /profile with the error account_already_linked_to_different_user.",
  request: { params: z.object({ provider }) },
  responses: { ...redirected, ...unauthenticated, ...notSetUp },
});

const unlinkProvider = createRoute({
  method: "delete",
  path: "/v1/profile/sign-in-methods/{provider}",
  summary: "Unlink Google, Microsoft or GitHub from the signed in user",
  request: { params: z.object({ provider }) },
  responses: {
    204: { description: "The provider is no longer a way to sign in" },
    409: { description: "The provider is the only way the user signs in; set a password through the password reset first", content: json(Problem) },
    ...unauthenticated,
  },
});

export async function sendTo(c: Context, redirect: Promise<{ redirectTo: string; sessionCookies: string[] }>) {
  const { redirectTo, sessionCookies } = await redirect;
  setCookies(c, sessionCookies);
  return c.json({ redirectTo }, 200);
}

export function providerCallbackRoutes(identity: Identity) {
  return new Hono<ApiEnv>().get(providerCallbackPath, (c) => identity.handleProviderCallback(c.req.raw));
}

export function signInProviderRoutes(identity: Identity) {
  return createRouter()
    .openapi(providers, (c) => c.json({ providers: identity.signInProviders() }, 200))
    .openapi(providerSignUp, (c) => sendTo(c, identity.startProviderSignUp(c.req.valid("param").provider, c.req.valid("json"))))
    .openapi(providerSignIn, (c) => sendTo(c, identity.startProviderSignIn(c.req.valid("param").provider, c.req.valid("json"))))
    .openapi(providerInvitedSignUp, (c) => {
      const { token, provider } = c.req.valid("param");
      return sendTo(c, identity.startProviderInvitedSignUp(provider, token, c.req.valid("json")));
    })
    .openapi(listMethods, async (c) =>
      c.json({ methods: await identity.signInMethods(c.req.raw.headers), providers: identity.signInProviders() }, 200),
    )
    .openapi(linkProvider, (c) => sendTo(c, identity.startLinkingProvider(c.req.valid("param").provider, c.req.raw.headers)))
    .openapi(unlinkProvider, async (c) => {
      await identity.unlinkProvider(c.req.valid("param").provider, c.req.raw.headers);
      return c.body(null, 204);
    });
}
