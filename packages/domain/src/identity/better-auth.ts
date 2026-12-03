import { accounts, sessions, users, verifications, type Database, type Transaction } from "@huygen/db";
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

export interface IdentityOptions {
  secret?: string | undefined;
  baseUrl?: string | undefined;
}

export function createBetterAuth(executor: Database | Transaction, { secret, baseUrl }: IdentityOptions) {
  return betterAuth({
    ...(secret ? { secret } : {}),
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    database: drizzleAdapter(executor, {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    emailAndPassword: { enabled: true, requireEmailVerification: false },
    telemetry: { enabled: false },
    logger: { level: "error" },
  });
}

export function isBetterAuthError(error: unknown, status: string) {
  return error instanceof APIError && error.status === status;
}
