import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, type Database } from "@huygen/db";
import type { RunningPostgres } from "@huygen/db/postgres";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { startEmptyDatabase } from "../../test/temporary-database";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { EmailAlreadyConfirmed, EmailConfirmationLinkInvalid, EmailConfirmationNotUsed, EmailNotConfirmed } from "./email-confirmation";
import { createIdentity, InvalidCredentials, type Actor } from "./identity";
import { inviteColleague } from "./invitations";

const database = createDatabase(inject("databaseUrl"));
const appUrl = "https://huygen.example";
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });
const identity = createIdentity(database, { ...testIdentityOptions, signUp: "open", baseUrl: appUrl, emailTransport: transport });
afterAll(() => closeDatabase(database));
afterEach(() => vi.useRealTimers());

const password = "correct horse battery";
const english = { language: "en" } as const;

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function emailsTo(address: string) {
  return transport.sentEmails().filter(({ to }) => to.includes(address));
}

async function confirmedOwner(): Promise<Actor> {
  const email = uniqueEmail();
  await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);
  await identity.confirmEmail({ token: tokenSentTo(email) });
  return identity.authenticate(sessionHeaders((await identity.signIn({ email, password })).sessionCookies), "owner");
}

async function invitationTo(email: string) {
  await inviteColleague(database, await confirmedOwner(), { email, role: "member" }, { transport, appUrl });
  return emailsTo(email).at(-1)!.text.match(/invitations\/([\w-]+)/)![1]!;
}

function tokenSentTo(address: string) {
  const sent = emailsTo(address);
  return sent.at(-1)!.text.match(/confirm-email\/([\w.-]+)/)![1]!;
}

describe("signing up under open", () => {
  it("does not sign in until the address is confirmed, and the link signs in to the new workspace as owner", async () => {
    const email = uniqueEmail();

    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);
    await expect(identity.signIn({ email, password })).rejects.toThrow(EmailNotConfirmed);

    const { session, sessionCookies } = await identity.confirmEmail({ token: tokenSentTo(email) });
    expect(session).toMatchObject({ email, role: "owner" });
    expect(await identity.authenticate(sessionHeaders(sessionCookies), "owner")).toMatchObject({ email, workspaceId: session.workspaceId });
    expect((await identity.signIn({ email, password })).session).toMatchObject({ email, workspaceId: session.workspaceId });
  });
});

describe("signing in before confirming", () => {
  it("is refused only once the password is right, so it does not tell who signed up", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);

    await expect(identity.signIn({ email, password: "a wrong password" })).rejects.toThrow(InvalidCredentials);
    await expect(identity.signIn({ email, password })).rejects.toThrow(
      "Confirm your email address before you sign in: follow the link in the email we sent you, or send the link again.",
    );
  });

  it("can send the link again, which confirms the address too", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);

    const answer = await identity.resendEmailConfirmation({ email }, english);

    expect(answer).toEqual({
      message: "If an account with this email address still needs confirming, we sent it a new link. The link works for 24 hours.",
    });
    expect(emailsTo(email)).toHaveLength(2);
    await identity.confirmEmail({ token: tokenSentTo(email) });
    expect((await identity.signIn({ email, password })).session.email).toBe(email);
  });

  it("answers an unknown or confirmed address the same, and sends it nothing", async () => {
    const unknown = uniqueEmail();
    const confirmed = (await confirmedOwner()).email;
    const sentBefore = emailsTo(confirmed).length;

    const answers = await Promise.all([
      identity.resendEmailConfirmation({ email: unknown }, english),
      identity.resendEmailConfirmation({ email: confirmed }, english),
      identity.resendEmailConfirmation({ email: uniqueEmail() }, english),
    ]);

    expect(new Set(answers.map(({ message }) => message)).size).toBe(1);
    expect(emailsTo(unknown)).toHaveLength(0);
    expect(emailsTo(confirmed)).toHaveLength(sentBefore);
  });
});

describe("the confirmation link", () => {
  it("says the address is already confirmed when it is followed again, without signing in", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);
    const token = tokenSentTo(email);
    await identity.confirmEmail({ token });

    await expect(identity.confirmEmail({ token })).rejects.toThrow(EmailAlreadyConfirmed);
  });

  it("is refused after 24 hours, and the account stays unconfirmed", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 25 * 60 * 60 * 1000 });

    await expect(identity.confirmEmail({ token: tokenSentTo(email) })).rejects.toThrow(
      "This link to confirm your email address has expired or is not valid. Sign in to send a new link.",
    );
    vi.useRealTimers();
    await expect(identity.signIn({ email, password })).rejects.toThrow(EmailNotConfirmed);
  });

  it("is refused when it was never sent", async () => {
    await expect(identity.confirmEmail({ token: "made-up-token" })).rejects.toThrow(EmailConfirmationLinkInvalid);
  });
});

describe("the confirmation email", () => {
  it("comes from Huygen at the sending address and holds a link to the app", async () => {
    const email = uniqueEmail();

    const answer = await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);

    expect(answer).toEqual({
      message: "We sent you an email with a link to confirm your address. Follow it within 24 hours to sign in to your new workspace.",
    });
    const [sent] = emailsTo(email);
    expect(sent).toMatchObject({
      from: { name: "Huygen", address: "huygen@mail.example" },
      replyTo: null,
      to: [email],
      subject: "Confirm your email address for Huygen",
      attachments: [],
    });
    expect(sent!.text).toContain(`Confirm your address and sign in: ${appUrl}/confirm-email/`);
    expect(sent!.text).toContain("The link works for 24 hours.");
  });

  it.each([
    ["nl", "Bevestig je e-mailadres voor Huygen", "Bevestig je adres en log in: "],
    ["de", "Bestätige deine E-Mail-Adresse für Huygen", "Bestätige deine Adresse und melde dich an: "],
    ["fr", "Confirmez votre adresse e-mail pour Huygen", "Confirmez votre adresse et connectez-vous : "],
  ] as const)("is written in %s when the browser asked in it", async (language, subject, linkIntro) => {
    const email = uniqueEmail();

    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, { language });

    const [sent] = emailsTo(email);
    expect(sent!.subject).toBe(subject);
    expect(sent!.text).toContain(`${linkIntro}${appUrl}/confirm-email/`);
  });
});

describe("an invitation", () => {
  it("counts as confirming the address of an account that signs up through it", async () => {
    const email = uniqueEmail();
    const token = await invitationTo(email);

    await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect((await identity.signIn({ email, password })).session.email).toBe(email);
  });

  it("confirms the address of an unconfirmed account that signs in through it", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Grace Hopper", email, password }, english);
    const token = await invitationTo(email);

    await identity.signInThroughInvitation({ token, email, password });

    expect((await identity.signIn({ email, password })).session.email).toBe(email);
  });
});

describe("under first", () => {
  const firstOnly = createIdentity(database, { ...testIdentityOptions, signUp: "first", baseUrl: appUrl, emailTransport: transport });

  it("asks no confirmation", async () => {
    expect(firstOnly.confirmsEmailAddresses()).toBe(false);
    expect(identity.confirmsEmailAddresses()).toBe(true);
    await expect(firstOnly.resendEmailConfirmation({ email: uniqueEmail() }, english)).rejects.toThrow(EmailConfirmationNotUsed);
    await expect(firstOnly.confirmEmail({ token: "any-token" })).rejects.toThrow(EmailConfirmationNotUsed);
  });

  it("signs in an account that never confirmed", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, english);

    expect((await firstOnly.signIn({ email, password })).session.email).toBe(email);
  });
});

describe("a server that switches from first to open", () => {
  let postgres: RunningPostgres;
  let emptyDatabase: Database;

  beforeAll(async () => {
    postgres = await startEmptyDatabase();
    emptyDatabase = createDatabase(postgres.url);
  }, 60_000);

  afterAll(async () => {
    await closeDatabase(emptyDatabase);
    await postgres.stop();
  });

  it("still signs in the account that signed up under first", async () => {
    const email = uniqueEmail();
    const options = { ...testIdentityOptions, baseUrl: appUrl, emailTransport: transport };
    await createIdentity(emptyDatabase, { ...options, signUp: "first" }).signUp({ name: "Ada Lovelace", email, password });

    const { session } = await createIdentity(emptyDatabase, { ...options, signUp: "open" }).signIn({ email, password });

    expect(session).toMatchObject({ email, role: "owner" });
  });
});
