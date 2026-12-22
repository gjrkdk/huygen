import { accounts, and, eq, lt, ne, or, users, type Database, type Transaction } from "@huygen/db";
import { APIError, type BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { InvalidInput } from "../invalid-input";
import type { ActivityProvider } from "../tracking/activity/activity-source";
import type { KeptActivity } from "../tracking/activity/kept-activity";
import { activityProviderOfProviderId, replaceEarlierConnections, type ActivitySetUp } from "./activity-connections";
import { calendarOfProviderId } from "./calendar-connections";
import type { BillingPort } from "./billing-port";
import { acceptInvitation, InvitationClosed, InvitationNotFound, openInvitation } from "./invitations";
import { anAccountExists, oneFirstSignUpAtATime, type SignUpPolicy } from "./sign-up-policy";
import { createOwnedWorkspace, holdWorkspaceInSession } from "./workspaces";

export interface ProviderKeys {
  clientId: string;
  clientSecret: string;
}

export const signInProviders = ["google", "microsoft", "github"] as const;

export type SignInProvider = (typeof signInProviders)[number];

export const signInMethods = ["password", ...signInProviders] as const;

export type SignInMethod = (typeof signInMethods)[number];

export type ConnectedProvider = SignInProvider | ActivityProvider;

export const providerNames: Record<ConnectedProvider, string> = { google: "Google", microsoft: "Microsoft", github: "GitHub", linear: "Linear" };

export const linkedFromTheProfileOnly: readonly SignInProvider[] = ["microsoft", "github"];

const providerIdOf: Record<SignInMethod, string> = { password: "credential", google: "google", microsoft: "microsoft", github: "github" };

export function signInProviderOfProviderId(providerId: string): SignInProvider | undefined {
  return signInProviders.find((provider) => providerIdOf[provider] === providerId);
}

export interface ProviderSignUpIntent {
  agreedToTermsAt: string | null;
  invitation: string | null;
}

const intentKey = "huygenSignUp";

const callbackPath = "/callback/:id";

const maxNameLength = 100;

export const signInProblems = {
  signup_disabled: "No Huygen account uses this address yet. Sign up first.",
  account_not_linked:
    "An account with this email address exists, but it is not linked to this way of signing in. Sign in to it, then link it from your profile.",
  sign_up_closed: "Sign up is closed on this server. Ask someone in a workspace to invite you.",
  invitation_for_another_address: "This invitation is for another email address. Use an account of the address it was sent to.",
  invitation_closed: "This invitation is no longer open. Ask for a new invitation.",
  terms_not_agreed: "Agree to the terms and the privacy statement to sign up.",
  email_does_not_match: "This account has another email address than your Huygen account. Link an account of the same address.",
  account_already_linked_to_different_user: "This account is already linked to another Huygen account.",
  email_not_verified: "Your GitHub account has no verified email address. Verify one at GitHub, then try again.",
} as const;

type SignInProblem = keyof typeof signInProblems;

export class ProviderNotSetUp extends Error {
  constructor(provider: SignInProvider) {
    super(`Signing in with ${providerNames[provider]} is not set up on this server.`);
  }
}

export class OnlySignInMethod extends Error {
  constructor(provider: SignInProvider) {
    const name = providerNames[provider];
    super(`${name} is the only way you sign in. Set a password through the password reset first, then unlink ${name}.`);
  }
}

function refusal(problem: SignInProblem) {
  return { error: problem, errorDescription: signInProblems[problem] };
}

function refuse(problem: SignInProblem): never {
  throw new APIError("FORBIDDEN", { code: problem, message: signInProblems[problem] });
}

export function signUpState(intent: ProviderSignUpIntent) {
  return { [intentKey]: intent };
}

async function stateOfThisCallback() {
  return (await getOAuthState()) as Record<string, unknown> | null;
}

async function intentOfThisCallback() {
  return (await stateOfThisCallback())?.[intentKey] as ProviderSignUpIntent | undefined;
}

async function refuseLinkingByAddress(database: Database, account: { userId: string; providerId: string }) {
  if (!linkedFromTheProfileOnly.some((provider) => providerIdOf[provider] === account.providerId)) return;
  if ((await stateOfThisCallback())?.link) return;
  const [existing] = await database.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, account.userId)).limit(1);
  if (existing) refuse("account_not_linked");
}

function sameAddress(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

async function refuseUnlessInvitedAddress(database: Database, token: string, email: string) {
  await database.transaction(async (transaction) => {
    const invitation = await openInvitation(transaction, token, new Date()).catch((error: unknown) => {
      if (error instanceof InvitationClosed || error instanceof InvitationNotFound) refuse("invitation_closed");
      throw error;
    });
    if (!sameAddress(invitation.email, email)) refuse("invitation_for_another_address");
  });
}

async function refuseUnlessFirstAccount(transaction: Transaction, user: { id: string; createdAt: Date }) {
  await oneFirstSignUpAtATime(transaction);
  const [earlier] = await transaction
    .select({ id: users.id })
    .from(users)
    .where(and(ne(users.id, user.id), or(lt(users.createdAt, user.createdAt), and(eq(users.createdAt, user.createdAt), lt(users.id, user.id)))))
    .limit(1);
  if (!earlier) return;
  await transaction.delete(users).where(eq(users.id, user.id));
  refuse("sign_up_closed");
}

async function userOf(database: Database, userId: string) {
  const [user] = await database.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, userId));
  return user!;
}

async function joinInvitedWorkspace(
  database: Database,
  token: string,
  user: { id: string; email: string },
  sessionToken: string,
  billing: BillingPort | null,
) {
  const now = new Date();
  await database.transaction(async (transaction) => {
    const invitation = await openInvitation(transaction, token, now);
    await acceptInvitation(transaction, invitation, user, now, billing).catch((error: unknown) => {
      if (!(error instanceof InvalidInput)) throw error;
    });
    await holdWorkspaceInSession(transaction, user.id, sessionToken, invitation.workspaceId);
  });
}

type ProviderUserInfoCheck = NonNullable<NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]>;

async function isOwnAddress(executor: Database | Transaction, user: { id?: string | undefined; email?: string | undefined }) {
  if (!user.id || !user.email) return false;
  const [own] = await executor.select({ email: users.email }).from(users).where(eq(users.id, user.id));
  return own !== undefined && sameAddress(own.email, user.email);
}

export function providerUserInfoCheck(executor: Database | Transaction): ProviderUserInfoCheck {
  return async ({ user, source }) => {
    const providerId = source.oauth?.providerId;
    if (!providerId) return;
    if (source.action === "create-user" && providerId === providerIdOf.github && !user.emailVerified) return refusal("email_not_verified");
    if (source.action === "link-account" && calendarOfProviderId(providerId) && !(await isOwnAddress(executor, user))) {
      return refusal("email_does_not_match");
    }
  };
}

export function providerSignUpHooks(
  database: Database,
  signUpPolicy: SignUpPolicy,
  hosted: boolean,
  freeAccessDays: number,
  billing: BillingPort | null,
  activitySetUp: ActivitySetUp,
  keptActivity: KeptActivity,
): BetterAuthOptions["databaseHooks"] {
  return {
    user: {
      create: {
        async before(user, context) {
          if (context?.path !== callbackPath) return;
          const intent = await intentOfThisCallback();
          if (!intent) refuse("signup_disabled");
          if (hosted && !intent.agreedToTermsAt) refuse("terms_not_agreed");
          if (intent.invitation) await refuseUnlessInvitedAddress(database, intent.invitation, user.email);
          else if (signUpPolicy !== "open" && (await anAccountExists(database))) refuse("sign_up_closed");
          return { data: { ...user, name: user.name.trim().slice(0, maxNameLength), image: null, emailVerified: true } };
        },
        async after(user, context) {
          if (context?.path !== callbackPath) return;
          const intent = (await intentOfThisCallback())!;
          await database.transaction(async (transaction) => {
            if (!intent.invitation && signUpPolicy !== "open") await refuseUnlessFirstAccount(transaction, user);
            if (intent.agreedToTermsAt) {
              await transaction.update(users).set({ agreedToTermsAt: new Date(intent.agreedToTermsAt) }).where(eq(users.id, user.id));
            }
            if (!intent.invitation) await createOwnedWorkspace(transaction, user, null, null, freeAccessDays);
          });
        },
      },
    },
    account: {
      create: {
        async before(account, context) {
          if (context?.path === callbackPath) await refuseLinkingByAddress(database, account);
        },
        async after(account) {
          await replaceEarlierConnections(database, keptActivity, activitySetUp, account);
        },
      },
      update: {
        async after(account) {
          if (activityProviderOfProviderId(account.providerId)) keptActivity.forget(account.userId);
        },
      },
    },
    session: {
      create: {
        async before(session, context) {
          if (context?.path !== callbackPath) return;
          const invitation = (await intentOfThisCallback())?.invitation;
          if (invitation) await refuseUnlessInvitedAddress(database, invitation, (await userOf(database, session.userId)).email);
        },
        async after(session, context) {
          if (context?.path !== callbackPath) return;
          const invitation = (await intentOfThisCallback())?.invitation;
          if (invitation) await joinInvitedWorkspace(database, invitation, await userOf(database, session.userId), session.token, billing);
        },
      },
    },
  };
}

export async function signInMethodsOf(database: Database, userId: string): Promise<SignInMethod[]> {
  const linked = await database.select({ providerId: accounts.providerId }).from(accounts).where(eq(accounts.userId, userId));
  return waysToSignInOf(linked);
}

function waysToSignInOf(linked: { providerId: string }[]) {
  return signInMethods.filter((method) => linked.some(({ providerId }) => providerId === providerIdOf[method]));
}

export async function unlinkProvider(database: Database, userId: string, provider: SignInProvider) {
  await database.transaction(async (transaction) => {
    const linked = await transaction
      .select({ providerId: accounts.providerId })
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .for("update");
    if (!linked.some(({ providerId }) => providerId === providerIdOf[provider])) return;
    if (waysToSignInOf(linked).length === 1) throw new OnlySignInMethod(provider);
    await transaction.delete(accounts).where(and(eq(accounts.userId, userId), eq(accounts.providerId, providerIdOf[provider])));
  });
}
