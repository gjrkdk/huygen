import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, type Database } from "@huygen/db";
import type { RunningPostgres } from "@huygen/db/postgres";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { fakeGoogle, fakeGoogleKeys, googleProfile, type ProviderRedirect } from "../../test/fake-sign-in-providers";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { startEmptyDatabase } from "../../test/temporary-database";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { OnlySignInMethod, ProviderNotSetUp, signInProblems } from "./social-sign-in";
import { createIdentity, SignUpClosed, type Identity } from "./identity";
import type { BillingPort } from "./billing-port";
import { fakeBillingPort } from "./fake-billing-port";
import { inviteColleague } from "./invitations";
import { keepSubscription } from "./subscription";
import { getProfile } from "./profile";
import { getWorkspacePlan } from "./workspace-plan";
import type { SignUpPolicy } from "./sign-up-policy";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => closeDatabase(database));

const appUrl = "https://huygen.example";
const password = "correct horse battery";
const transport = fakeEmailTransport({ sendingAddress: "huygen@mail.example" });

function identityOn(on: Database, options: { signUp?: SignUpPolicy; hosted?: boolean; freeAccessDays?: number; billing?: BillingPort } = {}) {
  return createIdentity(on, { ...testIdentityOptions, baseUrl: appUrl, google: fakeGoogleKeys, emailTransport: transport, ...options });
}

function passwordAccountsOn(on: Database) {
  return createIdentity(on, { ...testIdentityOptions, signUp: "open", baseUrl: appUrl, google: fakeGoogleKeys });
}

const identity = identityOn(database);
const hosted = identityOn(database, { hosted: true });
const accounts = passwordAccountsOn(database);

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

let google: ReturnType<typeof fakeGoogle>;
beforeEach(() => {
  google = fakeGoogle();
});
afterEach(() => google.restore());

function approve(on: Identity, redirect: ProviderRedirect, profile = googleProfile()) {
  return google.approve(on.handleProviderCallback, redirect, profile);
}

function problemIn(location: string) {
  return new URL(location, appUrl).searchParams.get("error");
}

async function invitationTo(email: string, on = database) {
  const { actor } = await passwordAccountsOn(on).signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  await inviteColleague(on, actor, { email, role: "member" }, { transport, appUrl });
  const [sent] = transport.sentEmails().filter(({ to }) => to.includes(email));
  return { inviter: actor, token: sent!.text.match(/invitations\/([\w-]+)/)![1]! };
}

describe("signing up with Google", () => {
  it("asks Google only for the profile and the email address", async () => {
    const { redirectTo } = await identity.startProviderSignUp("google", {});

    const authorization = new URL(redirectTo);
    expect(authorization.origin + authorization.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authorization.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(authorization.searchParams.get("redirect_uri")).toBe(`${appUrl}/api/auth/callback/google`);
    expect(authorization.searchParams.get("include_granted_scopes")).toBeNull();
  });

  it("creates an account with a confirmed address that owns a new workspace", async () => {
    const profile = googleProfile();

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignUp("google", {}), profile);

    expect(location).toBe("/time");
    const actor = await identity.authenticate(sessionHeaders(sessionCookies));
    expect(actor).toMatchObject({ email: profile.email, role: "owner" });
    expect(identity.confirmsEmailAddresses()).toBe(true);
    await expect(identity.resendEmailConfirmation({ email: profile.email }, { language: "en" })).resolves.toBeDefined();
    expect(transport.sentEmails().filter(({ to }) => to.includes(profile.email))).toHaveLength(0);
  });

  it("gives the new workspace as many days of free access as the server sets, none included", async () => {
    const onTheFreePlan = identityOn(database, { freeAccessDays: 0 });

    const { sessionCookies } = await approve(onTheFreePlan, await onTheFreePlan.startProviderSignUp("google", {}));

    const actor = await onTheFreePlan.authenticate(sessionHeaders(sessionCookies));
    expect(await getWorkspacePlan(database, actor, { billing: true })).toMatchObject({ plan: "free", daysOfFreeAccessLeft: 0 });
  });

  it("returns to the page the user asked for, and only on this site", async () => {
    expect((await approve(identity, await identity.startProviderSignUp("google", { next: "/invoices" }))).location).toBe("/invoices");
    expect((await approve(identity, await identity.startProviderSignUp("google", { next: "https://evil.example/" }))).location).toBe("/time");
    expect((await approve(identity, await identity.startProviderSignUp("google", { next: "//evil.example/" }))).location).toBe("/time");
  });
});

describe("signing up with Google on the hosted version", () => {
  it("is refused before leaving for Google without agreeing to the terms", async () => {
    await expect(hosted.startProviderSignUp("google", {})).rejects.toMatchObject({ fields: { agreedToTerms: signInProblems.terms_not_agreed } });
    await expect(hosted.startProviderSignUp("google", { agreedToTerms: false })).rejects.toMatchObject({
      fields: { agreedToTerms: signInProblems.terms_not_agreed },
    });
  });

  it("stores the moment the user agreed, before leaving for Google", async () => {
    const before = new Date();
    const redirect = await hosted.startProviderSignUp("google", { agreedToTerms: true });
    const after = new Date();

    const { sessionCookies } = await approve(hosted, redirect);

    const { agreedToTermsAt } = await getProfile(database, await hosted.authenticate(sessionHeaders(sessionCookies)));
    expect(agreedToTermsAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(agreedToTermsAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });
});

describe("signing up with Google under SIGN_UP", () => {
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

  it("lets the first account sign up under first, and refuses the next one before leaving for Google", async () => {
    const first = identityOn(empty, { signUp: "first" });

    const { sessionCookies } = await approve(first, await first.startProviderSignUp("google", {}));

    expect((await first.authenticate(sessionHeaders(sessionCookies))).role).toBe("owner");
    await expect(first.startProviderSignUp("google", {})).rejects.toThrow(SignUpClosed);
  });

  it("refuses a sign up that comes back from Google after the first account was made", async () => {
    const first = identityOn(empty, { signUp: "first" });
    const redirect = await first.startProviderSignUp("google", {});
    await passwordAccountsOn(empty).signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
    const profile = googleProfile();

    const { location, sessionCookies } = await approve(first, redirect, profile);

    expect(location.startsWith("/sign-up?")).toBe(true);
    expect(problemIn(location)).toBe("sign_up_closed");
    expect(sessionCookies.some((cookie) => cookie.includes("session_token=") && !cookie.includes("Max-Age=0"))).toBe(false);
    await expect(approve(first, await first.startProviderSignIn("google", {}), profile)).resolves.toMatchObject({ location: expect.stringContaining("error=signup_disabled") });
  });

  it("lets only one of two first Google sign ups that come back at the same moment in", async () => {
    const first = identityOn(empty, { signUp: "first" });
    const redirects = [await first.startProviderSignUp("google", {}), await first.startProviderSignUp("google", {})];
    google.answerTogether(2);

    const outcomes = await Promise.all(redirects.map((redirect) => approve(first, redirect)));

    expect(outcomes.map(({ location }) => problemIn(location)).sort()).toEqual([null, "sign_up_closed"]);
    const [signedIn] = outcomes.filter(({ location }) => location === "/time");
    expect((await first.authenticate(sessionHeaders(signedIn!.sessionCookies))).role).toBe("owner");
    expect(await first.signUpIsOpen()).toBe(false);
  });

  it("lets an invited colleague sign up with Google when sign up is closed", async () => {
    const first = identityOn(empty, { signUp: "first" });
    const profile = googleProfile();
    const { inviter, token } = await invitationTo(profile.email, empty);

    const { location, sessionCookies } = await approve(first, await first.startProviderInvitedSignUp("google", token, {}), profile);

    expect(location).toBe("/time");
    expect(await first.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });
});

describe("accepting an invitation with Google", () => {
  it("is refused when the Google address is not the invited address", async () => {
    const { token } = await invitationTo(uniqueEmail());
    const other = googleProfile();

    const { location } = await approve(identity, await identity.startProviderInvitedSignUp("google", token, {}), other);

    expect(location.startsWith(`/invitations/${token}?`)).toBe(true);
    expect(problemIn(location)).toBe("invitation_for_another_address");
    await expect(approve(identity, await identity.startProviderSignIn("google", {}), other)).resolves.toMatchObject({
      location: expect.stringContaining("error=signup_disabled"),
    });
  });

  it("adds the workspace to an existing account with the invited address", async () => {
    const email = uniqueEmail();
    await accounts.signUp({ name: "Grace Hopper", email, password });
    const { inviter, token } = await invitationTo(email);

    const { location, sessionCookies } = await approve(identity, await identity.startProviderInvitedSignUp("google", token, {}), googleProfile(email));

    expect(location).toBe("/time");
    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toMatchObject({ workspaceId: inviter.workspaceId, role: "member" });
  });

  it("counts the new member on the subscription of a paying workspace", async () => {
    const billing = fakeBillingPort();
    const paying = identityOn(database, { billing });
    const email = uniqueEmail();
    const { inviter, token } = await invitationTo(email);
    const subscriptionId = `sub_${randomUUID()}`;
    billing.keep({
      id: subscriptionId,
      customerId: "cus_Q1",
      workspaceId: inviter.workspaceId,
      status: "active",
      interval: "month",
      quantity: 1,
      currentPeriodEnd: new Date("2027-01-20T12:00:00Z"),
      cancelAt: null,
      pricePerMember: { amount: 900, currency: "EUR" },
    });
    await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId, workspaceId: inviter.workspaceId });

    await approve(paying, await paying.startProviderInvitedSignUp("google", token, {}), googleProfile(email));

    expect(billing.quantityChanges).toEqual([{ subscriptionId, quantity: 2 }]);
  });

  it("does not sign in an existing account of another address through the invitation", async () => {
    const other = uniqueEmail();
    await accounts.signUp({ name: "Grace Hopper", email: other, password });
    const { token } = await invitationTo(uniqueEmail());

    const { location, sessionCookies } = await approve(identity, await identity.startProviderInvitedSignUp("google", token, {}), googleProfile(other));

    expect(problemIn(location)).toBe("invitation_for_another_address");
    expect(sessionCookies.some((cookie) => cookie.includes("session_token=") && !cookie.includes("Max-Age=0"))).toBe(false);
  });

  it("asks for the agreement on the hosted version", async () => {
    const { token } = await invitationTo(uniqueEmail());

    await expect(hosted.startProviderInvitedSignUp("google", token, {})).rejects.toMatchObject({ fields: { agreedToTerms: signInProblems.terms_not_agreed } });
  });

  it("is refused before leaving for Google when the invitation is not valid", async () => {
    await expect(identity.startProviderInvitedSignUp("google", "not-a-token", {})).rejects.toThrow("This invitation link is not valid.");
  });
});

describe("signing in with Google", () => {
  it("links Google to an existing account with the same address", async () => {
    const email = uniqueEmail();
    const { actor } = await accounts.signUp({ name: "Ada Lovelace", email, password });

    const { location, sessionCookies } = await approve(identity, await identity.startProviderSignIn("google", {}), googleProfile(email.toUpperCase()));

    expect(location).toBe("/time");
    const headers = sessionHeaders(sessionCookies);
    expect(await identity.authenticate(headers)).toMatchObject({ userId: actor.userId, workspaceId: actor.workspaceId });
    expect(await identity.signInMethods(headers)).toEqual(["password", "google"]);
  });

  it("signs in the account the Google account is linked to", async () => {
    const profile = googleProfile();
    const signedUp = await approve(identity, await identity.startProviderSignUp("google", {}), profile);
    const { userId } = await identity.authenticate(sessionHeaders(signedUp.sessionCookies));

    const { sessionCookies } = await approve(identity, await identity.startProviderSignIn("google", { next: "/clients" }), profile);

    expect((await identity.authenticate(sessionHeaders(sessionCookies))).userId).toBe(userId);
  });

  it("does not sign up an address that has no account", async () => {
    const { location } = await approve(identity, await identity.startProviderSignIn("google", {}));

    expect(location.startsWith("/sign-in?")).toBe(true);
    expect(problemIn(location)).toBe("signup_disabled");
  });

  it("does not link an account whose address is not confirmed yet", async () => {
    const email = uniqueEmail();
    await identity.signUpAndSendConfirmation({ name: "Ada Lovelace", email, password }, { language: "en" });

    const { location } = await approve(identity, await identity.startProviderSignIn("google", {}), googleProfile(email));

    expect(problemIn(location)).toBe("account_not_linked");
  });
});

describe("the sign in methods of a profile", () => {
  it("lets a signed in user link Google and unlink it again while a password remains", async () => {
    const email = uniqueEmail();
    const { sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email, password });
    const headers = sessionHeaders(sessionCookies);
    expect(await identity.signInMethods(headers)).toEqual(["password"]);

    const linked = await approve(identity, await identity.startLinkingProvider("google", headers), googleProfile(email));

    expect(linked.location).toBe("/profile");
    expect(await identity.signInMethods(headers)).toEqual(["password", "google"]);
    await identity.unlinkProvider("google", headers);
    expect(await identity.signInMethods(headers)).toEqual(["password"]);
  });

  it("links a Google account of another address, keeping the address of the account, and signs in with it", async () => {
    const { actor, sessionCookies } = await accounts.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
    const headers = sessionHeaders(sessionCookies);
    const profile = googleProfile();

    const linked = await approve(identity, await identity.startLinkingProvider("google", headers), profile);

    expect(linked.location).toBe("/profile");
    expect(await identity.signInMethods(headers)).toEqual(["password", "google"]);
    const signIn = await approve(identity, await identity.startProviderSignIn("google", {}), profile);
    expect(await identity.authenticate(sessionHeaders(signIn.sessionCookies))).toMatchObject({ userId: actor.userId, email: actor.email });
  });

  it("refuses to unlink Google when it is the only way to sign in", async () => {
    const { sessionCookies } = await approve(identity, await identity.startProviderSignUp("google", {}));
    const headers = sessionHeaders(sessionCookies);

    expect(await identity.signInMethods(headers)).toEqual(["google"]);
    await expect(identity.unlinkProvider("google", headers)).rejects.toThrow(OnlySignInMethod);
    expect(await identity.signInMethods(headers)).toEqual(["google"]);
  });

  it("lets an account without a password set one through the password reset", async () => {
    const profile = googleProfile();
    await approve(identity, await identity.startProviderSignUp("google", {}), profile);

    await identity.requestPasswordReset({ email: profile.email }, { language: "en" });
    const [sent] = transport.sentEmails().filter(({ to }) => to.includes(profile.email));
    await identity.resetPassword({ token: sent!.text.match(/reset-password\/([\w-]+)/)![1]!, password });

    const { sessionCookies } = await identity.signIn({ email: profile.email, password });
    expect(await identity.signInMethods(sessionHeaders(sessionCookies))).toEqual(["password", "google"]);
  });
});

describe("a server without Google keys", () => {
  const withoutKeys = createIdentity(database, { ...testIdentityOptions, baseUrl: appUrl });

  it("offers no Google sign in and refuses to start one", async () => {
    expect(withoutKeys.signInProviders()).toEqual([]);
    expect(identity.signInProviders()).toEqual(["google"]);
    await expect(withoutKeys.startProviderSignUp("google", {})).rejects.toThrow(ProviderNotSetUp);
    await expect(withoutKeys.startProviderSignIn("google", {})).rejects.toThrow(ProviderNotSetUp);
  });
});
