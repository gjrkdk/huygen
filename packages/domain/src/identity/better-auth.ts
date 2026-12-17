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
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";

export const signUpPolicies = ["first", "open"] as const;

export type SignUpPolicy = (typeof signUpPolicies)[number];

export interface IdentityOptions {
  secret?: string | undefined;
  baseUrl?: string | undefined;
  signUp?: SignUpPolicy | undefined;
}

export const oauthPages = { signIn: "/oauth/sign-in", consent: "/oauth/consent" };

export interface ConnectionBinding {
  workspaceOf(userId: string, sessionToken: string): Promise<string>;
}

export function mcpResource(baseUrl: string) {
  return `${baseUrl}/mcp`;
}

const identitySchema = { user: users, session: sessions, account: accounts, verification: verifications };

function baseOptions(executor: Database | Transaction, { secret, baseUrl }: IdentityOptions) {
  return {
    ...(secret ? { secret } : {}),
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    emailAndPassword: { enabled: true, requireEmailVerification: false },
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

export function createBetterAuth(executor: Database | Transaction, options: IdentityOptions) {
  return betterAuth(baseOptions(executor, options));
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

export function isBetterAuthError(error: unknown, status: string) {
  return error instanceof APIError && error.status === status;
}
