import { fakeEmailTransport } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { password, sharedDatabaseOptions, uniqueEmail } from "./api";

const appUrl = "https://huygen.example";
const outbox = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });
const api = createApi({ ...sharedDatabaseOptions, signUp: "open", baseUrl: appUrl, emailTransport: outbox });
const firstOnly = createApi({ ...sharedDatabaseOptions, signUp: "first", baseUrl: appUrl, emailTransport: outbox });

const notConfirmed = "Confirm your email address before you sign in: follow the link in the email we sent you, or send the link again.";

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return api.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

function tokenSentTo(address: string) {
  const sent = outbox.sentEmails().filter(({ to }) => to.includes(address));
  return sent.at(-1)!.text.match(/confirm-email\/([\w.-]+)/)![1]!;
}

function cookieOf(response: Response) {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

describe("signing up under open", () => {
  it("sends a link instead of signing in, and the link signs in to the new workspace as owner", async () => {
    const email = uniqueEmail();

    const signedUp = await post("/v1/sign-up", { name: "Ada Lovelace", email, password }, { "accept-language": "nl" });
    expect(signedUp.status).toBe(202);
    expect(signedUp.headers.getSetCookie()).toEqual([]);
    expect(await signedUp.json()).toEqual({
      message: "We sent you an email with a link to confirm your address. Follow it within 24 hours to sign in to your new workspace.",
    });
    expect(outbox.sentEmails().find(({ to }) => to.includes(email))!.subject).toBe("Bevestig je e-mailadres voor Huygen");

    const refused = await post("/v1/sign-in", { email, password });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: notConfirmed });

    const confirmed = await post(`/v1/email-confirmation/${tokenSentTo(email)}`, {});
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({ user: { email }, role: "owner" });
    const session = await api.request("/v1/session", { headers: { cookie: cookieOf(confirmed) } });
    expect(await session.json()).toMatchObject({ user: { email }, role: "owner" });

    expect((await post("/v1/sign-in", { email, password })).status).toBe(200);
  });

  it("says so when the link is followed again after the address is confirmed", async () => {
    const email = uniqueEmail();
    await post("/v1/sign-up", { name: "Ada Lovelace", email, password });
    const token = tokenSentTo(email);
    await post(`/v1/email-confirmation/${token}`, {});

    const followedAgain = await post(`/v1/email-confirmation/${token}`, {});

    expect(followedAgain.status).toBe(409);
    expect(followedAgain.headers.getSetCookie()).toEqual([]);
    expect(await followedAgain.json()).toEqual({ error: "Your email address is already confirmed. Sign in to go to your workspace." });
  });

  it("refuses a link that is not valid", async () => {
    const refused = await post("/v1/email-confirmation/not-a-token", {});

    expect(refused.status).toBe(410);
    expect(await refused.json()).toEqual({
      error: "This link to confirm your email address has expired or is not valid. Sign in to send a new link.",
    });
  });

  it("sends the link again, with the same answer for any address", async () => {
    const email = uniqueEmail();
    await post("/v1/sign-up", { name: "Ada Lovelace", email, password });

    const answers = await Promise.all([email, uniqueEmail()].map((address) => post("/v1/email-confirmation", { email: address })));

    expect(answers.map(({ status }) => status)).toEqual([202, 202]);
    const [known, unknown] = await Promise.all(answers.map((answer) => answer.json()));
    expect(known).toEqual(unknown);
    expect(outbox.sentEmails().filter(({ to }) => to.includes(email))).toHaveLength(2);
  });
});

describe("under first", () => {
  it("has no email confirmation", async () => {
    const resent = await firstOnly.request("/v1/email-confirmation", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: uniqueEmail() }),
    });

    expect(resent.status).toBe(404);
    expect(await resent.json()).toEqual({ error: "This server does not confirm email addresses." });
  });
});
