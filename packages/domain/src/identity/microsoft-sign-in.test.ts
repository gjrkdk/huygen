import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, type Database } from "@huygen/db";
import type { RunningPostgres } from "@huygen/db/postgres";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { fakeGoogleKeys, fakeMicrosoft, fakeMicrosoftKeys, microsoftProfile, type ProviderRedirect } from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { startEmptyDatabase } from "../../test/temporary-database";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { createIdentity, SignUpClosed, type Identity } from "./identity";
import { inviteColleague } from "./invitations";
import { getProfile } from "./profile";
import { OnlySignInMethod, ProviderNotSetUp, signInProblems } from "./social-sign-in";
import type { SignUpPolicy } from "./sign-up-policy";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const password = "correct horse battery";
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });

function identityOn(on: Database, options: { signUp?: SignUpPolicy; hosted?: boolean } = {}) {
  return createIdentity(on, { ...testIdentityOptions, baseUrl: appUrl, microsoft: fakeMicrosoftKeys, emailTransport: transport, ...options });
}

function passwordAccountsOn(on: Database) {
  return createIdentity(on, { ...testIdentityOptions, signUp: "open", baseUrl: appUrl });
}

const identity = identityOn(database);
const hosted = identityOn(database, { hosted: true });
const accounts = passwordAccountsOn(database);

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

let microsoft: ReturnType<typeof fakeMicrosoft>;
beforeEach(() => {
  microsoft = fakeMicrosoft();
});
afterEach(() => microsoft.restore());

function approve(on: Identity, redirect: ProviderRedirect, profile = microsoftProfile()) {
  return microsoft.approve(on.handleProviderCallback, redirect, profile);
}

function problemIn(location: string) {
  return new URL(location, appUrl).searchParams.get("error");
}

function signedIn(sessionCookies: string[]) {
  return sessionCookies.some((cookie) => cookie.includes("session_token=") && !cookie.includes("Max-Age=0"));
}

async function invitationTo(email: string, on = database) {
  const { actor } = await passwordAccountsOn(on).signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  await inviteColleague(on, actor, { email, role: "member" }, { transport, appUrl });
  const [sent] = transport.sentEmails().filter(({ to }) => to.includes(email));
  return { inviter: actor, token: sent!.text.match(/invitations\/([\w-]+)/)![1]! };
}

describe("signing up with Microsoft", () => {
  it("asks Microsoft, for work and personal accounts, only for the profile and the email address", async () => {
    const { redirectTo } = await identity.startProviderSignUp("microsoft", {});

    const authorization = new URL(redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(authorization.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/microsoft`);
    expect(authorization.searchParams.get("client_id")).toBe(fakeMicrosoftKeys.clientId);
  });

  it("creates an account with a confirmed address that owns a new workspace", async () => {
    const profile = microsoftProfile();

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignUp("microsoft", { next: "/invoices" }), profile);

    expect(location).toBe("/invoices");
    const headers = sessionHeaders(sessionCookies);
    expect(await identity.authenticate(headers)).toMatchObject({ email: profile.email, role: "owner" });
    expect(await identity.signInMethods(headers)).toEqual(["microsoft"]);
    expect(transport.sentEmails().filter(({ to }) => to.includes(profile.email))).toHaveLength(0);
  });

  it("is refused on the hosted version before leaving for Microsoft without agreeing to the terms, and stores the agreement", async () => {
    await expect(hosted.startProviderSignUp("microsoft", {})).rejects.toMatchObject({ fields: { agreedToTerms: signInProblems.terms_not_agreed } });

    const before = new Date();
    const { sessionCookies } = await approve(hosted, await hosted.startProviderSignUp("microsoft", { agreedToTerms: true }));

    const { agreedToTermsAt } = await getProfile(database, await hosted.authenticate(sessionHeaders(sessionCookies)));
    expect(agreedToTermsAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });
});

describe("signing up with Microsoft under SIGN_UP=first", () => {
  let postgres: RunningPostgres;
  let empty: Database;

  beforeEach(async () => {
    postgres = await startEmptyDatabase();
    empty = createDatabase(postgres.url);
  }, 60_000);

  afterEach(async () => {
    await closeDatabase(empty);
    await postgres.stop();
  });

  it("lets the first account sign up, then only an invitation", async () => {
    const first = identityOn(empty, { signUp: "first" });

    const { sessionCookies } = await approve(first, await first.startProviderSignUp("microsoft", {}));
    expect((await first.authenticate(sessionHeaders(sessionCookies))).role).toBe("owner");
    await expect(first.startProviderSignUp("microsoft", {})).rejects.toThrow(SignUpClosed);

    const profile = microsoftProfile();
    const { inviter, token } = await invitationTo(profile.email, empty);
    const invited = await approve(first, await first.startProviderInvitedSignUp("microsoft", token, {}), profile);
    expect(await first.authenticate(sessionHeaders(invited.sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });
});

describe("a Microsoft sign in for the address of an existing account", () => {
  it("never links to it, and says to sign in first and link Microsoft from the profile", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignIn("microsoft", {}), microsoftProfile(email));

    expect(location.startsWith("/sign-in?")).toBe(true);
    expect(new URL(location, appUrl).searchParams.get("provider")).toBe("microsoft");
    expect(problemIn(location)).toBe("account_not_linked");
    expect(signedIn(sessionCookies)).toBe(false);
    const { sessionCookies: own } = await accounts.signIn({ email, password });
    expect(await identity.signInMethods(sessionHeaders(own))).toEqual(["password"]);
  });

  it("is refused the same way when signing up", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    const { location } = await approve(identity, await identity.startProviderSignUp("microsoft", {}), microsoftProfile(email.toUpperCase()));

    expect(location.startsWith("/sign-up?")).toBe(true);
    expect(problemIn(location)).toBe("account_not_linked");
  });

  it("is refused for an account whose address is not confirmed yet", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, { language: "en" });

    const { location } = await approve(identity, await identity.startProviderSignIn("microsoft", {}), microsoftProfile(email));

    expect(problemIn(location)).toBe("account_not_linked");
  });

  it("is refused through an invitation of that address", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Grace Hopper", email, password });
    const { token } = await invitationTo(email);

    const { location, sessionCookies } = await approve(
      identity,
      await identity.startProviderInvitedSignUp("microsoft", token, {}),
      microsoftProfile(email),
    );

    expect(location.startsWith(`/invitations/${token}?`)).toBe(true);
    expect(problemIn(location)).toBe("account_not_linked");
    expect(signedIn(sessionCookies)).toBe(false);
  });
});

describe("accepting an invitation with Microsoft", () => {
  it("joins the workspace with the invited address and refuses another", async () => {
    const profile = microsoftProfile();
    const { inviter, token } = await invitationTo(profile.email);

    const other = await approve(identity, await identity.startProviderInvitedSignUp("microsoft", token, {}));
    expect(problemIn(other.location)).toBe("invitation_for_another_address");

    const { location, sessionCookies } = await approve(identity, await identity.startProviderInvitedSignUp("microsoft", token, {}), profile);
    expect(location).toBe("/time");
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });
});

describe("Microsoft on the profile", () => {
  it("links Microsoft while signed in, then signs in with it, and unlinks it while a password remains", async () => {
    const email = uniqueEmail();
    const { actor, sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email, password });
    const headers = sessionHeaders(sessionCookies);
    const profile = microsoftProfile(email);

    const linked = await approve(identity, await identity.startLinkingProvider("microsoft", headers), profile);

    expect(linked.location).toBe("/profile");
    expect(await identity.signInMethods(headers)).toEqual(["password", "microsoft"]);
    const signIn = await approve(identity, await identity.startProviderSignIn("microsoft", {}), profile);
    expect(await identity.authenticate(sessionHeaders(signIn.sessionCookies))).toMatchObject({ userId: actor.userId });
    await identity.unlinkProvider("microsoft", headers);
    expect(await identity.signInMethods(headers)).toEqual(["password"]);
  });

  it("links a Microsoft account of another address, keeping the address of the account, and signs in with it", async () => {
    const { actor, sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
    const headers = sessionHeaders(sessionCookies);
    const profile = microsoftProfile();

    const linked = await approve(identity, await identity.startLinkingProvider("microsoft", headers), profile);

    expect(linked.location).toBe("/profile");
    expect(await identity.signInMethods(headers)).toEqual(["password", "microsoft"]);
    const signIn = await approve(identity, await identity.startProviderSignIn("microsoft", {}), profile);
    expect(await identity.authenticate(sessionHeaders(signIn.sessionCookies))).toMatchObject({ userId: actor.userId, email: actor.email });
  });

  it("refuses to unlink Microsoft when it is the only way to sign in", async () => {
    const { sessionCookies } = await approve(identity, await identity.startProviderSignUp("microsoft", {}));
    const headers = sessionHeaders(sessionCookies);

    await expect(identity.unlinkProvider("microsoft", headers)).rejects.toThrow(OnlySignInMethod);
    await expect(identity.unlinkProvider("microsoft", headers)).rejects.toThrow(
      "Microsoft is the only way you sign in. Set a password through the password reset first, then unlink Microsoft.",
    );
    expect(await identity.signInMethods(headers)).toEqual(["microsoft"]);
  });
});

describe("a server without Microsoft keys", () => {
  const withoutKeys = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys });

  it("offers no Microsoft sign in and refuses to start one", async () => {
    expect(withoutKeys.signInProviders()).toEqual(["google"]);
    expect(identity.signInProviders()).toEqual(["microsoft"]);
    await expect(withoutKeys.startProviderSignUp("microsoft", {})).rejects.toThrow(ProviderNotSetUp);
    await expect(withoutKeys.startProviderSignIn("microsoft", {})).rejects.toThrow("Signing in with Microsoft is not set up on this server.");
  });
});
