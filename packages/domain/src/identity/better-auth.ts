import {
  accounts,
  calendarProviders,
  jwks,
  oauthAccessTokens,
  oauthClientAssertions,
  oauthClientResources,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  oauthResources,
  sessions,
  users,
  verifications,
  type CalendarProvider,
  type Database,
  type Transaction,
} from "@huygen/db";
import { mcp } from "@better-auth/mcp";
import { APIError, betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth, jwt } from "better-auth/plugins";
import { activityProviders } from "../tracking/activity/activity-source";
import type { KeptActivity } from "../tracking/activity/kept-activity";
import type { KeptCalendarLinks } from "../tracking/calendar/kept-calendar-links";
import type { EmailTransport } from "../billing/email-transport";
import type { BillingPort } from "./billing-port";
import { emailConfirmationLinkValidSeconds } from "./email-confirmation";
import { gitHubUserInfo } from "./github-account";
import { activityOAuthProviders, activityProviderIdOf, type ActivitySetUp } from "./activity-connections";
import { calendarOAuthProvider, calendarProviderIdOf } from "./calendar-connections";
import { providerUserInfoCheck, signInProviders, type ProviderKeys, type SignInProvider } from "./social-sign-in";
import { passwordResetLinkValidSeconds } from "./password-reset";
import type { SignUpPolicy } from "./sign-up-policy";

export interface IdentityOptions {
  secret?: string | undefined;
  baseUrl?: string | undefined;
  signUp?: SignUpPolicy | undefined;
  emailTransport?: EmailTransport | null | undefined;
  hosted?: boolean | undefined;
  freeAccessDays?: number | undefined;
  billing?: BillingPort | null | undefined;
  google?: ProviderKeys | null | undefined;
  microsoft?: ProviderKeys | null | undefined;
  github?: ProviderKeys | null | undefined;
  gitHubAppSlug?: string | null | undefined;
  linear?: ProviderKeys | null | undefined;
  keptActivity?: KeptActivity | undefined;
  keptCalendarLinks?: KeptCalendarLinks | undefined;
}

export type SendPasswordReset = (reset: { user: { email: string }; token: string }) => Promise<void>;

export const oauthPages = { signIn: "/oauth/sign-in", consent: "/oauth/consent" };

export interface ConnectionBinding {
  workspaceOf(userId: string, sessionToken: string): Promise<string>;
}

export function mcpResource(baseUrl: string) {
  return `${baseUrl}/mcp`;
}

const identitySchema = { user: users, session: sessions, account: accounts, verification: verifications };

export const providerCallbackPath = "/api/auth/callback/:provider";

export function providersOn({ baseUrl, google, microsoft, github }: IdentityOptions): SignInProvider[] {
  if (!baseUrl) return [];
  return signInProviders.filter((provider) => ({ google, microsoft, github })[provider]);
}

function isCalendarProvider(provider: SignInProvider): provider is CalendarProvider {
  return calendarProviders.some((calendar) => calendar === provider);
}

export function calendarProvidersOn(options: IdentityOptions): CalendarProvider[] {
  return providersOn(options).filter(isCalendarProvider);
}

export function activitySetUpOf({ baseUrl, github, gitHubAppSlug, linear }: IdentityOptions): ActivitySetUp {
  if (!baseUrl) return { github: null, linear: null };
  return { github: github && gitHubAppSlug ? { keys: github, slug: gitHubAppSlug } : null, linear: linear ?? null };
}

const workAndPersonalAccounts = "common";

const profileAndEmailAddress = ["openid", "profile", "email"];

function signInWithProviders(executor: Database | Transaction, options: IdentityOptions) {
  const on = providersOn(options);
  if (on.length === 0 && activityOAuthProviders(activitySetUpOf(options)).length === 0) return {};
  const { google, microsoft, github } = options;
  return {
    socialProviders: {
      ...(google
        ? { google: { ...google, disableImplicitSignUp: true, includeGrantedScopes: false, prompt: "select_account" as const } }
        : {}),
      ...(microsoft
        ? {
            microsoft: {
              ...microsoft,
              tenantId: workAndPersonalAccounts,
              disableDefaultScope: true,
              scope: profileAndEmailAddress,
              disableProfilePhoto: true,
              disableImplicitSignUp: true,
              prompt: "select_account" as const,
            },
          }
        : {}),
      ...(github ? { github: { ...github, disableImplicitSignUp: true, getUserInfo: gitHubUserInfo } } : {}),
    },
    account: {
      accountLinking: {
        enabled: true,
        allowDifferentEmails: true,
        trustedProviders: [...on, ...calendarProvidersOn(options).map(calendarProviderIdOf), ...activityProviders.map(activityProviderIdOf)],
      },
    },
    user: { validateUserInfo: providerUserInfoCheck(executor) },
    onAPIError: { errorURL: "/sign-in" },
  };
}

function connectionPlugins(options: IdentityOptions) {
  const config = [
    ...calendarProvidersOn(options).map((provider) => calendarOAuthProvider(provider, options[provider]!)),
    ...activityOAuthProviders(activitySetUpOf(options)),
  ];
  return config.length === 0 ? [] : [genericOAuth({ config })];
}

function baseOptions(executor: Database | Transaction, options: IdentityOptions, sendResetPassword?: SendPasswordReset) {
  const { secret, baseUrl } = options;
  return {
    ...signInWithProviders(executor, options),
    ...(secret ? { secret } : {}),
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: passwordResetLinkValidSeconds,
      ...(sendResetPassword ? { sendResetPassword } : {}),
    },
    emailVerification: { expiresIn: emailConfirmationLinkValidSeconds, autoSignInAfterVerification: true },
    telemetry: { enabled: false },
    logger: { level: "error" as const },
    database: drizzleAdapter(executor, {
      provider: "pg",
      schema: {
        ...identitySchema,
        jwks,
        oauthClient: oauthClients,
        oauthResource: oauthResources,
        oauthClientResource: oauthClientResources,
        oauthRefreshToken: oauthRefreshTokens,
        oauthAccessToken: oauthAccessTokens,
        oauthConsent: oauthConsents,
        oauthClientAssertion: oauthClientAssertions,
      },
    }),
  };
}

export function createBetterAuth(
  executor: Database | Transaction,
  options: IdentityOptions,
  sendResetPassword?: SendPasswordReset,
  databaseHooks?: BetterAuthOptions["databaseHooks"],
) {
  return betterAuth({
    ...baseOptions(executor, options, sendResetPassword),
    plugins: connectionPlugins(options),
    ...(databaseHooks ? { databaseHooks } : {}),
  });
}

export function createConnectableAuth(database: Database, secret: string | undefined, baseUrl: string, binding: ConnectionBinding) {
  return betterAuth({
    ...baseOptions(database, { secret, baseUrl }),
    plugins: [
      jwt(),
      mcp({
        resource: mcpResource(baseUrl),
        loginPage: oauthPages.signIn,
        consentPage: oauthPages.consent,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        postLogin: {
          page: oauthPages.consent,
          shouldRedirect: () => false,
          consentReferenceId: ({ user, session }) => binding.workspaceOf(user.id, session.token),
        },
        customAccessTokenClaims: ({ referenceId }) => ({ workspace_id: referenceId }),
      }),
    ],
  });
}

export function isBetterAuthError(error: unknown, status: string, code?: string) {
  return error instanceof APIError && error.status === status && (code === undefined || error.body?.code === code);
}
