import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { createIdentity, Unauthenticated } from "./identity";
import { PasswordResetLinkInvalid, PasswordResetNotSetUp } from "./password-reset";

const database = createDatabase(inject("databaseUrl"));
const appUrl = "https://huygen.example";
const refusedAddress = `refused-${randomUUID()}@example.com`;
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example", refusedRecipients: [refusedAddress] });
const accounts = createIdentity(database, testIdentityOptions);
const identity = createIdentity(database, { ...testIdentityOptions, signUp: "first", baseUrl: appUrl, emailTransport: transport });
afterAll(() => closeDatabase(database));
afterEach(() => vi.useRealTimers());

const password = "correct horse battery";
const newPassword = "a brand new password";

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
    const { sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { language: "en" });
    await identity.resetPassword({ token: tokenSentTo(email), password: newPassword });

    await expect(identity.authenticate(sessionHeaders(sessionCookies))).rejects.toThrow(Unauthenticated);
    await expect(identity.signIn({ email, password })).rejects.toThrow();
    const { session } = await identity.signIn({ email, password: newPassword });
    expect(session.email).toBe(email);
  });

  it("refuses a link that was already used", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });
    await identity.requestPasswordReset({ email }, { language: "en" });
    const token = tokenSentTo(email);
    await identity.resetPassword({ token, password: newPassword });

    await expect(identity.resetPassword({ token, password: "yet another password" })).rejects.toThrow(PasswordResetLinkInvalid);
    expect((await identity.signIn({ email, password: newPassword })).session.email).toBe(email);
  });

  it("refuses a link after one hour", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });
    await identity.requestPasswordReset({ email }, { language: "en" });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60 * 1000 });

    await expect(identity.resetPassword({ token: tokenSentTo(email), password: newPassword })).rejects.toThrow(PasswordResetLinkInvalid);
    vi.useRealTimers();
    expect((await identity.signIn({ email, password })).session.email).toBe(email);
  });

  it("refuses a link that was never sent", async () => {
    await expect(identity.resetPassword({ token: "made-up-token", password: newPassword })).rejects.toThrow(PasswordResetLinkInvalid);
  });

  it("answers an unknown address the same as a known one, and sends it nothing", async () => {
    const known = uniqueEmail();
    const unknown = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email: known, password });

    const answers = await Promise.all([
      identity.requestPasswordReset({ email: known }, { language: "en" }),
      identity.requestPasswordReset({ email: unknown }, { language: "en" }),
    ]);

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual({
      message: "If an account uses this email address, we sent it a link to choose a new password. The link works for one hour.",
    });
    expect(emailsTo(known)).toHaveLength(1);
    expect(emailsTo(unknown)).toHaveLength(0);
  });
});

describe("a reset email that cannot be sent", () => {
  it("answers the same as any other address, and is logged", async () => {
    await accounts.signUp({ name: "Ada Lovelace", email: refusedAddress, password });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const answer = await identity.requestPasswordReset({ email: refusedAddress }, { language: "en" });

    expect(answer).toEqual(await identity.requestPasswordReset({ email: uniqueEmail() }, { language: "en" }));
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith("A password reset email could not be sent:", expect.any(Error)));
    expect(emailsTo(refusedAddress)).toHaveLength(0);
    logged.mockRestore();
  });
});

describe("the reset email", () => {
  it("comes from Huygen at the sending address and holds a link to the app", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { language: "en" });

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
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    await identity.requestPasswordReset({ email }, { language });

    const [sent] = emailsTo(email);
    expect(sent!.subject).toBe(subject);
    expect(sent!.text).toContain(`${linkIntro}${appUrl}/reset-password/`);
  });
});

describe.each([
  ["without an email transport", createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl })],
  ["without the configured address of the app", createIdentity(database, { ...testIdentityOptions, emailTransport: transport })],
])("%s", (_, notSetUp) => {
  it("is not available", () => {
    expect(notSetUp.passwordResetIsAvailable()).toBe(false);
    expect(identity.passwordResetIsAvailable()).toBe(true);
  });

  it("refuses to send a link and to set a password", async () => {
    const email = uniqueEmail();
    await notSetUp.signUp({ name: "Ada Lovelace", email, password });

    await expect(notSetUp.requestPasswordReset({ email }, { language: "en" })).rejects.toThrow(PasswordResetNotSetUp);
    await expect(notSetUp.resetPassword({ token: "any-token", password: newPassword })).rejects.toThrow(PasswordResetNotSetUp);
    expect(emailsTo(email)).toHaveLength(0);
  });

  it("says why", () => {
    expect(new PasswordResetNotSetUp().message).toBe("Password reset is not set up on this server.");
  });
});
