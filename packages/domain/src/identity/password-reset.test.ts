import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { EmailNotConfigured } from "../billing/invoice-errors";
import { createIdentity, Unauthenticated } from "./identity";
import { PasswordResetLinkInvalid } from "./password-reset";

const database = createDatabase(inject("databaseUrl"));
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });
const identity = createIdentity(database, { ...testIdentityOptions, emailTransport: transport });
afterAll(() => closeDatabase(database));
afterEach(() => vi.useRealTimers());

const password = "correct horse battery";
const newPassword = "a brand new password";
const appUrl = "https://huygen.example";

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function emailsTo(address: string) {
  return transport.sentEmails().filter(({ to }) => to.includes(address));
}

function tokenSentTo(address: string) {
  const [email] = emailsTo(address);
  return email!.text.match(/reset-password\/([\w-]+)/)![1]!;
}

describe("resetting a forgotten password", () => {
  it("sets the new password through the link and ends every other session", async () => {
    const email = uniqueEmail();
    const { sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { appUrl, language: "en" });
    await identity.resetPassword({ token: tokenSentTo(email), password: newPassword });

    await expect(identity.authenticate(sessionHeaders(sessionCookies))).rejects.toThrow(Unauthenticated);
    await expect(identity.signIn({ email, password })).rejects.toThrow();
    const { session } = await identity.signIn({ email, password: newPassword });
    expect(session.email).toBe(email);
  });

  it("refuses a link that was already used", async () => {
    const email = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email, password });
    await identity.requestPasswordReset({ email }, { appUrl, language: "en" });
    const token = tokenSentTo(email);
    await identity.resetPassword({ token, password: newPassword });

    await expect(identity.resetPassword({ token, password: "yet another password" })).rejects.toThrow(PasswordResetLinkInvalid);
    expect((await identity.signIn({ email, password: newPassword })).session.email).toBe(email);
  });

  it("refuses a link after one hour", async () => {
    const email = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email, password });
    await identity.requestPasswordReset({ email }, { appUrl, language: "en" });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });

    await expect(identity.resetPassword({ token: tokenSentTo(email), password: newPassword })).rejects.toThrow(PasswordResetLinkInvalid);
    vi.useRealTimers();
    expect((await identity.signIn({ email, password })).session.email).toBe(email);
  });

  it("refuses a link that was never sent", async () => {
    await expect(identity.resetPassword({ token: "made-up-token", password: newPassword })).rejects.toThrow(PasswordResetLinkInvalid);
  });

  it("says why a link is refused and what to do", () => {
    expect(new PasswordResetLinkInvalid().message).toBe(
      "This link to reset your password has expired or has already been used. Ask for a new link.",
    );
  });

  it("answers an unknown address the same as a known one, and sends it nothing", async () => {
    const known = uniqueEmail();
    const unknown = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email: known, password });

    const answers = await Promise.all([
      identity.requestPasswordReset({ email: known }, { appUrl, language: "en" }),
      identity.requestPasswordReset({ email: unknown }, { appUrl, language: "en" }),
    ]);

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual({
      message: "If an account uses this email address, we sent it a link to choose a new password. The link works for one hour.",
    });
    expect(emailsTo(known)).toHaveLength(1);
    expect(emailsTo(unknown)).toHaveLength(0);
  });
});

describe("the reset email", () => {
  it("comes from Huygen at the sending address and holds a link to the app", async () => {
    const email = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { appUrl, language: "en" });

    const [sent] = emailsTo(email);
    expect(sent).toMatchObject({
      from: { name: "Huygen", address: "huygen@mail.example" },
      replyTo: null,
      to: [email],
      subject: "Reset your Huygen password",
      attachments: [],
    });
    expect(sent!.text).toContain(`Choose a new password: ${appUrl}/reset-password/`);
    expect(sent!.text).toContain("The link works once, within one hour.");
  });

  it.each([
    ["nl", "Stel je wachtwoord voor Huygen opnieuw in", "Kies een nieuw wachtwoord: "],
    ["de", "Setze dein Passwort für Huygen zurück", "Wähle ein neues Passwort: "],
    ["fr", "Réinitialisez votre mot de passe Huygen", "Choisissez un nouveau mot de passe : "],
  ] as const)("is written in %s when the browser asked in it", async (language, subject, linkIntro) => {
    const email = uniqueEmail();
    await identity.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { appUrl, language });

    const [sent] = emailsTo(email);
    expect(sent!.subject).toBe(subject);
    expect(sent!.text).toContain(`${linkIntro}${appUrl}/reset-password/`);
  });
});

describe("without an email transport", () => {
  const withoutEmail = createIdentity(database, testIdentityOptions);

  it("is not available", () => {
    expect(withoutEmail.passwordResetIsAvailable()).toBe(false);
    expect(identity.passwordResetIsAvailable()).toBe(true);
  });

  it("refuses to send a link and to set a password", async () => {
    const email = uniqueEmail();
    await withoutEmail.signUp({ name: "Ada Lovelace", email, password });

    await expect(withoutEmail.requestPasswordReset({ email }, { appUrl, language: "en" })).rejects.toThrow(EmailNotConfigured);
    await expect(withoutEmail.resetPassword({ token: "any-token", password: newPassword })).rejects.toThrow(EmailNotConfigured);
  });
});
