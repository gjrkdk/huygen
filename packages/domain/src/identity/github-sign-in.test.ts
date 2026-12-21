import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, type Database } from "@huygen/db";
import type { RunningPostgres } from "@huygen/db/postgres";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { fakeGitHub, fakeGitHubKeys, fakeGoogleKeys, gitHubProfile, type ProviderRedirect } from "../../test/fake-sign-in-providers";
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
  return createIdentity(on, { ...testIdentityOptions, baseUrl: appUrl, github: fakeGitHubKeys, emailTransport: transport, ...options });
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

let github: ReturnType<typeof fakeGitHub>;
beforeEach(() => {
  github = fakeGitHub();
});
afterEach(() => github.restore());

function approve(on: Identity, redirect: ProviderRedirect, profile = gitHubProfile()) {
  return github.approve(on.handleProviderCallback, redirect, profile);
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

describe("signing up with GitHub", () => {
  it("leaves for the GitHub App of this server and comes back to this server", async () => {
    const { redirectTo } = await identity.startProviderSignUp("github", {});

    const authorization = new URL(redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/github`);
    expect(authorization.searchParams.get("client_id")).toBe(fakeGitHubKeys.clientId);
  });

  it("creates an account with the verified address, confirmed, that owns a new workspace", async () => {
    const profile = gitHubProfile();

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignUp("github", { next: "/invoices" }), profile);

    expect(location).toBe("/invoices");
    const headers = sessionHeaders(sessionCookies);
    expect(await identity.authenticate(headers)).toMatchObject({ email: profile.email, role: "owner" });
    expect(await identity.signInMethods(headers)).toEqual(["github"]);
    expect(transport.sentEmails().filter(({ to }) => to.includes(profile.email))).toHaveLength(0);
  });

  it("is refused with a message when GitHub reports no verified address", async () => {
    const profile = { ...gitHubProfile(), emailVerified: false };

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignUp("github", {}), profile);

    expect(location.startsWith("/sign-up?")).toBe(true);
    expect(new URL(location, appUrl).searchParams.get("provider")).toBe("github");
    expect(problemIn(location)).toBe("email_not_verified");
    expect(signedIn(sessionCookies)).toBe(false);
    expect(signInProblems.email_not_verified).toBe("Your GitHub account has no verified email address. Verify one at GitHub, then try again.");
  });

  it("takes another verified address when the primary address is not verified, never the noreply address of GitHub", async () => {
    const verified = uniqueEmail();
    const profile = { ...gitHubProfile(), emailVerified: false, otherVerifiedEmails: [verified] };

    const { sessionCookies } = await approve(identity, await identity.startProviderSignUp("github", {}), profile);

    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ email: verified, role: "owner" });
  });

  it.each([
    ["GitHub cannot be reached", "https://api.github.com/user", "unreachable"],
    ["GitHub fails to give the profile", "https://api.github.com/user", 503],
    ["GitHub fails to give the email addresses", "https://api.github.com/user/emails", 503],
    ["the GitHub App may not read the email addresses", "https://api.github.com/user/emails", 403],
  ] as const)("comes back with a problem, and no account, when %s", async (_, url, failure) => {
    const profile = { ...gitHubProfile(), publicEmail: true };
    github.failUserApi(url, failure);

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignUp("github", {}), profile);

    expect(location.startsWith("/sign-up?")).toBe(true);
    expect(new URL(location, appUrl).searchParams.get("provider")).toBe("github");
    expect(problemIn(location)).toBe("unable_to_get_user_info");
    expect(signedIn(sessionCookies)).toBe(false);
  });

  it("is refused on the hosted version before leaving for GitHub without agreeing to the terms, and stores the agreement", async () => {
    await expect(hosted.startProviderSignUp("github", {})).rejects.toMatchObject({ fields: { agreedToTerms: signInProblems.terms_not_agreed } });

    const before = new Date();
    const { sessionCookies } = await approve(hosted, await hosted.startProviderSignUp("github", { agreedToTerms: true }));

    const { agreedToTermsAt } = await getProfile(database, await hosted.authenticate(sessionHeaders(sessionCookies)));
    expect(agreedToTermsAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  });
});

describe("signing up with GitHub under SIGN_UP=first", () => {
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

    const { sessionCookies } = await approve(first, await first.startProviderSignUp("github", {}));
    expect((await first.authenticate(sessionHeaders(sessionCookies))).role).toBe("owner");
    await expect(first.startProviderSignUp("github", {})).rejects.toThrow(SignUpClosed);

    const profile = gitHubProfile();
    const { inviter, token } = await invitationTo(profile.email, empty);
    const invited = await approve(first, await first.startProviderInvitedSignUp("github", token, {}), profile);
    expect(await first.authenticate(sessionHeaders(invited.sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });
});

describe("signing in with GitHub", () => {
  it("signs in the account GitHub is linked to", async () => {
    const profile = gitHubProfile();
    const signUp = await approve(identity, await identity.startProviderSignUp("github", {}), profile);
    const { userId } = await identity.authenticate(sessionHeaders(signUp.sessionCookies));

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignIn("github", {}), profile);

    expect(location).toBe("/time");
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ userId });
  });

  it("never links to an existing account by its address, and says to sign in first and link GitHub from the profile", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignIn("github", {}), gitHubProfile(email));

    expect(location.startsWith("/sign-in?")).toBe(true);
    expect(new URL(location, appUrl).searchParams.get("provider")).toBe("github");
    expect(problemIn(location)).toBe("account_not_linked");
    expect(signedIn(sessionCookies)).toBe(false);
    const { sessionCookies: own } = await accounts.signIn({ email, password });
    expect(await identity.signInMethods(sessionHeaders(own))).toEqual(["password"]);
  });

  it("is refused the same way when signing up for the address of an existing account", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Ada Lovelace", email, password });

    const { location } = await approve(identity, await identity.startProviderSignUp("github", {}), gitHubProfile(email.toUpperCase()));

    expect(location.startsWith("/sign-up?")).toBe(true);
    expect(problemIn(location)).toBe("account_not_linked");
  });
});

describe("accepting an invitation with GitHub", () => {
  it("joins the workspace only with the invited address as the verified address", async () => {
    const profile = gitHubProfile();
    const { inviter, token } = await invitationTo(profile.email);

    const other = await approve(identity, await identity.startProviderInvitedSignUp("github", token, {}));
    expect(problemIn(other.location)).toBe("invitation_for_another_address");
    const unverified = await approve(identity, await identity.startProviderInvitedSignUp("github", token, {}), { ...gitHubProfile(profile.email), emailVerified: false });
    expect(problemIn(unverified.location)).toBe("email_not_verified");

    const { location, sessionCookies } = await approve(identity, await identity.startProviderInvitedSignUp("github", token, {}), profile);
    expect(location).toBe("/time");
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });
});

describe("GitHub on the profile", () => {
  it("links GitHub of another address while signed in, then signs in with it, and unlinks it while a password remains", async () => {
    const { actor, sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
    const headers = sessionHeaders(sessionCookies);
    const profile = gitHubProfile();

    const linked = await approve(identity, await identity.startLinkingProvider("github", headers), profile);

    expect(linked.location).toBe("/profile");
    expect(await identity.signInMethods(headers)).toEqual(["password", "github"]);
    expect(await identity.authenticate(headers)).toMatchObject({ email: actor.email });
    const signIn = await approve(identity, await identity.startProviderSignIn("github", {}), profile);
    expect(await identity.authenticate(sessionHeaders(signIn.sessionCookies))).toMatchObject({ userId: actor.userId });
    await identity.unlinkProvider("github", headers);
    expect(await identity.signInMethods(headers)).toEqual(["password"]);
  });

  it("refuses to link a GitHub account that is linked to another Huygen account", async () => {
    const profile = gitHubProfile();
    await approve(identity, await identity.startProviderSignUp("github", {}), profile);
    const { sessionCookies } = await accounts.signUp({ name: "Grace Hopper", email: uniqueEmail(), password });
    const headers = sessionHeaders(sessionCookies);

    const { location } = await approve(identity, await identity.startLinkingProvider("github", headers), profile);

    expect(location.startsWith("/profile?")).toBe(true);
    expect(problemIn(location)).toBe("account_already_linked_to_different_user");
    expect(await identity.signInMethods(headers)).toEqual(["password"]);
  });

  it("refuses to unlink GitHub when it is the only way to sign in", async () => {
    const { sessionCookies } = await approve(identity, await identity.startProviderSignUp("github", {}));
    const headers = sessionHeaders(sessionCookies);

    await expect(identity.unlinkProvider("github", headers)).rejects.toThrow(OnlySignInMethod);
    await expect(identity.unlinkProvider("github", headers)).rejects.toThrow(
      "GitHub is the only way you sign in. Set a password through the password reset first, then unlink GitHub.",
    );
    expect(await identity.signInMethods(headers)).toEqual(["github"]);
  });
});

describe("a server without GitHub keys", () => {
  const withoutKeys = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys });

  it("offers no GitHub sign in and refuses to start one", async () => {
    expect(withoutKeys.signInProviders()).toEqual(["google"]);
    expect(identity.signInProviders()).toEqual(["github"]);
    await expect(withoutKeys.startProviderSignUp("github", {})).rejects.toThrow(ProviderNotSetUp);
    await expect(withoutKeys.startProviderSignIn("github", {})).rejects.toThrow("Signing in with GitHub is not set up on this server.");
  });
});
