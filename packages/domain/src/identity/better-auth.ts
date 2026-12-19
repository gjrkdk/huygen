import {
  accounts,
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
  type Database,
  type Transaction,
} from "@huygen/db";
import { mcp } from "@better-auth/mcp";
import { APIError, betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth, jwt } from "better-auth/plugins";
import type { EmailTransport } from "../billing/email-transport";
import { emailConfirmationLinkValidSeconds } from "./email-confirmation";
import { googleCalendarProvider } from "./google-calendar";
import type { GoogleKeys } from "./google-sign-in";
import { passwordResetLinkValidSeconds } from "./password-reset";
import type { SignUpPolicy } from "./sign-up-policy";

export interface IdentityOptions {
  secret?: string | undefined;
  baseUrl?: string | undefined;
  signUp?: SignUpPolicy | undefined;
  emailTransport?: EmailTransport | null | undefined;
  hosted?: boolean | undefined;
  google?: GoogleKeys | null | undefined;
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

export const googleCallbackPath = "/api/auth/callback/google";

function signInWithGoogle(google: GoogleKeys | null | undefined) {
  if (!google) return {};
  return {
    socialProviders: {
      google: { ...google, disableImplicitSignUp: true, includeGrantedScopes: false, prompt: "select_account" as const },
    },
    account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
    onAPIError: { errorURL: "/sign-in" },
  };
}

function googlePlugins(google: GoogleKeys | null | undefined) {
  return google ? [genericOAuth({ config: [googleCalendarProvider(google)] })] : [];
}

function baseOptions(executor: Database | Transaction, { secret, baseUrl, google }: IdentityOptions, sendResetPassword?: SendPasswordReset) {
  return {
    ...signInWithGoogle(baseUrl ? google : null),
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
    plugins: googlePlugins(options.baseUrl ? options.google : null),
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
