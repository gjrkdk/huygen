import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { createIdentity } from "./identity";
import { inviteColleague } from "./invitations";
import { getProfile } from "./profile";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });
const hosted = createIdentity(database, { ...testIdentityOptions, hosted: true });
const selfHosted = createIdentity(database, testIdentityOptions);
const hostedWithConfirmation = createIdentity(database, {
  ...testIdentityOptions,
  hosted: true,
  baseUrl: appUrl,
  emailTransport: transport,
});

const password = "correct horse battery";
const english = { language: "en" } as const;
const agreementMissing = "Agree to the terms and the privacy statement to sign up.";

function newAccount() {
  return { name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password };
}

async function invitationTo(email: string) {
  const { actor } = await hosted.signUp({ ...newAccount(), agreedToTerms: true });
  await inviteColleague(database, actor, { email, role: "member" }, { transport, appUrl });
  const sent = transport.sentEmails().filter(({ to }) => to.includes(email));
  return sent.at(-1)!.text.match(/invitations\/([\w-]+)/)![1]!;
}

describe("signing up on the hosted version", () => {
  it("is refused without agreeing to the terms and the privacy statement", async () => {
    const account = newAccount();

    await expect(hosted.signUp(account)).rejects.toMatchObject({ fields: { agreedToTerms: agreementMissing } });
    await expect(hosted.signUp({ ...account, agreedToTerms: false })).rejects.toMatchObject({ fields: { agreedToTerms: agreementMissing } });
    await expect(hosted.signIn(account)).rejects.toThrow("The email address or password is wrong.");
  });

  it("stores the moment the user agreed with the account", async () => {
    const before = new Date();

    const { actor } = await hosted.signUp({ ...newAccount(), agreedToTerms: true });

    const { agreedToTermsAt } = await getProfile(database, actor);
    expect(agreedToTermsAt).toBeInstanceOf(Date);
    expect(agreedToTermsAt!.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
    expect(agreedToTermsAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("asks for the agreement when the email address is confirmed by a link too, and stores it", async () => {
    const account = newAccount();

    await expect(hostedWithConfirmation.signUpAndSendConfirmation(account, english)).rejects.toMatchObject({
      fields: { agreedToTerms: agreementMissing },
    });
    await hostedWithConfirmation.signUpAndSendConfirmation({ ...account, agreedToTerms: true }, english);

    const token = transport
      .sentEmails()
      .filter(({ to }) => to.includes(account.email))
      .at(-1)!
      .text.match(/confirm-email\/([\w.-]+)/)![1]!;
    const { sessionCookies } = await hostedWithConfirmation.confirmEmail({ token });
    const actor = await hostedWithConfirmation.authenticate(sessionHeaders(sessionCookies), "owner");
    expect((await getProfile(database, actor)).agreedToTermsAt).toBeInstanceOf(Date);
  });

  it("asks for the agreement when signing up through an invitation, and stores it", async () => {
    const account = newAccount();
    const token = await invitationTo(account.email);

    await expect(hosted.signUpThroughInvitation({ ...account, token })).rejects.toMatchObject({
      fields: { agreedToTerms: agreementMissing },
    });
    const { actor } = await hosted.signUpThroughInvitation({ ...account, token, agreedToTerms: true });

    expect((await getProfile(database, actor)).agreedToTermsAt).toBeInstanceOf(Date);
  });
});

describe("signing up on a server that is not hosted", () => {
  it("asks for no agreement and stores none", async () => {
    const { actor } = await selfHosted.signUp(newAccount());

    expect((await getProfile(database, actor)).agreedToTermsAt).toBeNull();
  });
});
