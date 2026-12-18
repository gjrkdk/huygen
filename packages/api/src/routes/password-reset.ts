import { createRoute, z } from "@hono/zod-openapi";
import type { Identity } from "@huygen/domain";
import { browserLanguageOf } from "../browser-language";
import { createRouter } from "../router";
import { invalidInput, json, Problem } from "../schemas";

const PasswordResetState = z
  .object({ available: z.boolean().openapi({ description: "false when this server has no email transport to send the link with" }) })
  .openapi("PasswordResetState");

const PasswordResetRequest = z
  .object({ email: z.email().openapi({ example: "ada@example.com" }) })
  .openapi("PasswordResetRequest");

const PasswordResetRequested = z
  .object({ message: z.string().openapi({ description: "The same for an address with an account and one without" }) })
  .openapi("PasswordResetRequested");

const NewPassword = z
  .object({ password: z.string().min(8).max(128).openapi({ example: "correct horse battery" }) })
  .openapi("NewPassword");

const emailMissing = { 404: { description: "Email is not set up on this server", content: json(Problem) } } as const;

const requestedMessage =
  "If an account uses this email address, we sent it a link to choose a new password. The link works for one hour.";

const passwordResetState = createRoute({
  method: "get",
  path: "/v1/password-reset",
  summary: "Show whether a forgotten password can be reset",
  description: "A password is reset through a link sent by email, so this is available only on a server with an email transport.",
  responses: { 200: { description: "Whether password reset is available", content: json(PasswordResetState) } },
});

const requestPasswordReset = createRoute({
  method: "post",
  path: "/v1/password-reset",
  summary: "Send a link to choose a new password",
  description:
    "Emails a link that works once, for one hour, in the language of the Accept-Language header (English, Dutch, German or French; English otherwise). The answer is the same whether or not an account uses the address.",
  request: { body: { content: json(PasswordResetRequest), required: true } },
  responses: {
    202: { description: "The link is sent if an account uses the address", content: json(PasswordResetRequested) },
    ...invalidInput,
    ...emailMissing,
  },
});

const resetPassword = createRoute({
  method: "post",
  path: "/v1/password-reset/{token}",
  summary: "Choose a new password with the link from the email",
  description: "Sets the new password and ends every session of the user, who then signs in with the new password.",
  request: {
    params: z.object({ token: z.string().openapi({ description: "The token from the link in the email" }) }),
    body: { content: json(NewPassword), required: true },
  },
  responses: {
    204: { description: "The new password is set and every session has ended" },
    ...invalidInput,
    ...emailMissing,
    410: { description: "The link has expired, has already been used or is not valid", content: json(Problem) },
  },
});

export function passwordResetRoutes(identity: Identity) {
  return createRouter()
    .openapi(passwordResetState, (c) => c.json({ available: identity.passwordResetIsAvailable() }, 200))
    .openapi(requestPasswordReset, async (c) => {
      await identity.requestPasswordReset(c.req.valid("json"), {
        appUrl: identity.appUrlOf(c.req.raw),
        language: browserLanguageOf(c.req.header("accept-language")),
      });
      return c.json({ message: requestedMessage }, 202);
    })
    .openapi(resetPassword, async (c) => {
      await identity.resetPassword({ token: c.req.valid("param").token, password: c.req.valid("json").password });
      return c.body(null, 204);
    });
}
