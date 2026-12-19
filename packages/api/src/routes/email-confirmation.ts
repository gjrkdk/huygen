import { createRoute, z } from "@hono/zod-openapi";
import type { Identity } from "@huygen/domain";
import { browserLanguageOf } from "../browser-language";
import { createRouter } from "../router";
import { invalidInput, json, Problem } from "../schemas";
import { EmailConfirmationSent, Session, session, setCookies } from "./identity";

const EmailConfirmationRequest = z
  .object({ email: z.email().openapi({ example: "ada@example.com" }) })
  .openapi("EmailConfirmationRequest");

const notUsed = {
  404: { description: "This server does not confirm email addresses: it does so only under SIGN_UP=open", content: json(Problem) },
} as const;

const resendEmailConfirmation = createRoute({
  method: "post",
  path: "/v1/email-confirmation",
  summary: "Send the link to confirm an email address again",
  description:
    "Emails a new link that works for 24 hours, in the language of the Accept-Language header, if an account with this address still needs confirming. The answer is the same for any address.",
  request: { body: { content: json(EmailConfirmationRequest), required: true } },
  responses: {
    202: { description: "The link is sent if an account with this address still needs confirming", content: json(EmailConfirmationSent) },
    ...invalidInput,
    ...notUsed,
  },
});

const confirmEmail = createRoute({
  method: "post",
  path: "/v1/email-confirmation/{token}",
  summary: "Confirm an email address with the link from the email, and sign in",
  request: { params: z.object({ token: z.string().openapi({ description: "The token from the link in the email" }) }) },
  responses: {
    200: { description: "Confirmed and signed in to the new workspace; the session cookie is set", content: json(Session) },
    ...notUsed,
    409: { description: "The address is already confirmed; sign in instead", content: json(Problem) },
    410: { description: "The link has expired or is not valid", content: json(Problem) },
  },
});

export function emailConfirmationRoutes(identity: Identity) {
  return createRouter()
    .openapi(resendEmailConfirmation, async (c) => {
      const sending = { language: browserLanguageOf(c.req.header("accept-language")) };
      return c.json(await identity.resendEmailConfirmation(c.req.valid("json"), sending), 202);
    })
    .openapi(confirmEmail, async (c) => {
      const { session: confirmed, sessionCookies } = await identity.confirmEmail({ token: c.req.valid("param").token });
      setCookies(c, sessionCookies);
      return c.json(session(confirmed), 200);
    });
}
