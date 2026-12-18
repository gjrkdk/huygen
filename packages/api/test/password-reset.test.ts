import { describe, expect, it } from "vitest";
import { api, apiWithoutPeppol as apiWithoutEmail, email as outbox, password, uniqueEmail } from "./api";

const newPassword = "a brand new password";

function post(target: typeof api, path: string, body: unknown, headers: Record<string, string> = {}) {
  return target.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

async function signedUp() {
  const address = uniqueEmail();
  expect((await post(api, "/v1/sign-up", { name: "Ada Lovelace", email: address, password })).status).toBe(201);
  return address;
}

function emailsTo(address: string) {
  return outbox.sentEmails().filter(({ to }) => to.includes(address));
}

function tokenSentTo(address: string) {
  return emailsTo(address)[0]!.text.match(/reset-password\/([\w-]+)/)![1]!;
}

describe("password reset", () => {
  it("is available on a server with email, and not without", async () => {
    expect(await (await api.request("/v1/password-reset")).json()).toEqual({ available: true });
    expect(await (await apiWithoutEmail.request("/v1/password-reset")).json()).toEqual({ available: false });
  });

  it("answers a known and an unknown address the same, to a visitor", async () => {
    const known = await signedUp();

    const answers = await Promise.all([known, uniqueEmail()].map((address) => post(api, "/v1/password-reset", { email: address })));

    expect(answers.map(({ status }) => status)).toEqual([202, 202]);
    const [knownBody, unknownBody] = await Promise.all(answers.map((answer) => answer.json()));
    expect(knownBody).toEqual(unknownBody);
    expect(knownBody).toEqual({
      message: "If an account uses this email address, we sent it a link to choose a new password. The link works for one hour.",
    });
  });

  it("sets the new password through the link, once", async () => {
    const address = await signedUp();
    await post(api, "/v1/password-reset", { email: address });
    const token = tokenSentTo(address);

    expect((await post(api, `/v1/password-reset/${token}`, { password: newPassword })).status).toBe(204);
    expect((await post(api, "/v1/sign-in", { email: address, password: newPassword })).status).toBe(200);

    const reused = await post(api, `/v1/password-reset/${token}`, { password: "yet another password" });
    expect(reused.status).toBe(410);
    expect(await reused.json()).toEqual({
      error: "This link to reset your password has expired or has already been used. Ask for a new link.",
    });
  });

  it.each([
    ["nl-BE,nl;q=0.9,en;q=0.8", "Stel je wachtwoord voor Huygen opnieuw in"],
    ["ja,de;q=0.5,fr;q=0.7", "Réinitialisez votre mot de passe Huygen"],
    ["ja", "Reset your Huygen password"],
  ])("writes the email in the language of the browser that asked: %s", async (acceptLanguage, subject) => {
    const address = await signedUp();

    await post(api, "/v1/password-reset", { email: address }, { "accept-language": acceptLanguage });

    expect(emailsTo(address)[0]!.subject).toBe(subject);
  });

  it("is refused without an email transport", async () => {
    const requested = await post(apiWithoutEmail, "/v1/password-reset", { email: uniqueEmail() });
    expect(requested.status).toBe(404);
    expect(await requested.json()).toEqual({ error: "Email is not set up on this server." });
    expect((await post(apiWithoutEmail, "/v1/password-reset/any-token", { password: newPassword })).status).toBe(404);
  });
});
