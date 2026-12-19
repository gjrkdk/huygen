import { accounts, and, eq, lt, ne, or, users, type Database, type Transaction } from "@huygen/db";
import { APIError, type BetterAuthOptions } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { InvalidInput } from "../invalid-input";
import { acceptInvitation, InvitationClosed, InvitationNotFound, openInvitation } from "./invitations";
import { anAccountExists, oneFirstSignUpAtATime, type SignUpPolicy } from "./sign-up-policy";
import { createOwnedWorkspace, holdWorkspaceInSession } from "./workspaces";

export interface GoogleKeys {
  clientId: string;
  clientSecret: string;
}

export const signInProviders = ["google"] as const;

export type SignInProvider = (typeof signInProviders)[number];

export const signInMethods = ["password", "google"] as const;

export type SignInMethod = (typeof signInMethods)[number];

const providerIdOf: Record<SignInMethod, string> = { password: "credential", google: "google" };

export interface GoogleSignUpIntent {
  agreedToTermsAt: string | null;
  invitation: string | null;
}

const intentKey = "huygenSignUp";

const callbackPath = "/callback/:id";

const maxNameLength = 100;

export const googleSignInProblems = {
  signup_disabled: "No Huygen account uses this Google address yet. Sign up first.",
  account_not_linked:
    "An account with this email address exists, but its address is not confirmed yet. Confirm it through the link we emailed, then sign in with Google.",
  sign_up_closed: "Sign up is closed on this server. Ask someone in a workspace to invite you.",
  invitation_for_another_address: "This invitation is for another email address. Use the Google account of the address it was sent to.",
  invitation_closed: "This invitation is no longer open. Ask for a new invitation.",
  terms_not_agreed: "Agree to the terms and the privacy statement to sign up.",
  email_does_not_match: "This Google account has another email address than your Huygen account. Link the Google account of the same address.",
  account_already_linked_to_different_user: "This Google account is already linked to another Huygen account.",
} as const;

type GoogleSignInProblem = keyof typeof googleSignInProblems;

export class GoogleNotSetUp extends Error {
  constructor() {
    super("Signing in with Google is not set up on this server.");
  }
}

export class OnlySignInMethod extends Error {
  constructor() {
    super("Google is the only way you sign in. Set a password through the password reset first, then unlink Google.");
  }
}

function refuse(problem: GoogleSignInProblem): never {
  throw new APIError("FORBIDDEN", { code: problem, message: googleSignInProblems[problem] });
}

export function signUpState(intent: GoogleSignUpIntent) {
  return { [intentKey]: intent };
}

async function intentOfThisCallback() {
  const state = (await getOAuthState()) as Record<string, unknown> | null;
  return state?.[intentKey] as GoogleSignUpIntent | undefined;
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

async function joinInvitedWorkspace(database: Database, token: string, user: { id: string; email: string }, sessionToken: string) {
  const now = new Date();
  await database.transaction(async (transaction) => {
    const invitation = await openInvitation(transaction, token, now);
    await acceptInvitation(transaction, invitation, user, now).catch((error: unknown) => {
      if (!(error instanceof InvalidInput)) throw error;
    });
    await holdWorkspaceInSession(transaction, user.id, sessionToken, invitation.workspaceId);
  });
}

export function googleSignUpHooks(database: Database, signUpPolicy: SignUpPolicy, hosted: boolean): BetterAuthOptions["databaseHooks"] {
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
            if (!intent.invitation) await createOwnedWorkspace(transaction, user, null, null);
          });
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
          if (invitation) await joinInvitedWorkspace(database, invitation, await userOf(database, session.userId), session.token);
        },
      },
    },
  };
}

export async function signInMethodsOf(database: Database, userId: string): Promise<SignInMethod[]> {
  const linked = await database.select({ providerId: accounts.providerId }).from(accounts).where(eq(accounts.userId, userId));
  return signInMethods.filter((method) => linked.some(({ providerId }) => providerId === providerIdOf[method]));
}

export async function unlinkGoogle(database: Database, userId: string) {
  await database.transaction(async (transaction) => {
    const linked = await transaction
      .select({ providerId: accounts.providerId })
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .for("update");
    if (!linked.some(({ providerId }) => providerId === providerIdOf.google)) return;
    if (linked.length === 1) throw new OnlySignInMethod();
    await transaction.delete(accounts).where(and(eq(accounts.userId, userId), eq(accounts.providerId, providerIdOf.google)));
  });
}
