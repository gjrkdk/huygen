import { accounts, and, desc, eq, type Database, type Transaction } from "@huygen/db";
import { freshAccessTokenOf, refreshTokens, type TokenEndpoint } from "./provider-tokens";
import type { ProviderKeys } from "./social-sign-in";

export const connectionStatuses = ["not_connected", "connected", "disconnected"] as const;

export type ConnectionStatus = (typeof connectionStatuses)[number];

type ProblemClass = new () => Error;

export interface ProviderConnection extends TokenEndpoint {
  providerId: string;
  keys: ProviderKeys;
  problems: { notConnected: ProblemClass; unavailable: ProblemClass; accessRefused: ProblemClass };
}

export function connectionOfUser(providerId: string, userId: string) {
  return and(eq(accounts.userId, userId), eq(accounts.providerId, providerId));
}

export const storedTokens = {
  accessToken: accounts.accessToken,
  refreshToken: accounts.refreshToken,
  accessTokenExpiresAt: accounts.accessTokenExpiresAt,
};

function latestConnection(executor: Database | Transaction, providerId: string, userId: string) {
  return executor
    .select({ id: accounts.id, ...storedTokens })
    .from(accounts)
    .where(connectionOfUser(providerId, userId))
    .orderBy(desc(accounts.updatedAt))
    .limit(1);
}

export async function connectionStatusOf(database: Database, providerId: string, userId: string): Promise<ConnectionStatus> {
  const [connection] = await latestConnection(database, providerId, userId);
  if (!connection) return "not_connected";
  return connection.refreshToken ? "connected" : "disconnected";
}

const forgotten = { accessToken: null, refreshToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

async function forgetRefusedTokens(database: Database, refusedToken: string, providerId: string, userId: string) {
  await database
    .update(accounts)
    .set(forgotten)
    .where(and(connectionOfUser(providerId, userId), eq(accounts.accessToken, refusedToken)));
}

function refreshedOneAtATime(database: Database, connection: ProviderConnection, userId: string, refusedToken: string | null) {
  return database.transaction(async (transaction) => {
    const [stored] = await latestConnection(transaction, connection.providerId, userId).for("update");
    if (!stored?.refreshToken) return { outcome: "ended" } as const;
    const refreshedMeanwhile = freshAccessTokenOf(stored);
    if (refreshedMeanwhile && refreshedMeanwhile !== refusedToken) return { outcome: "refreshed", accessToken: refreshedMeanwhile } as const;
    const refresh = await refreshTokens(connection, connection.keys, stored.refreshToken);
    if (refresh.outcome === "ended") await transaction.update(accounts).set(forgotten).where(eq(accounts.id, stored.id));
    if (refresh.outcome !== "refreshed") return refresh;
    await transaction.update(accounts).set(refresh.tokens).where(eq(accounts.id, stored.id));
    return { outcome: "refreshed", accessToken: refresh.tokens.accessToken } as const;
  });
}

async function refreshedAccessToken(database: Database, connection: ProviderConnection, userId: string, refusedToken: string | null) {
  const refresh = await refreshedOneAtATime(database, connection, userId, refusedToken);
  if (refresh.outcome === "ended") throw new connection.problems.notConnected();
  if (refresh.outcome === "unavailable") throw new connection.problems.unavailable();
  return refresh.accessToken;
}

export async function readThroughConnection<Answer>(
  database: Database,
  connection: ProviderConnection,
  userId: string,
  read: (accessToken: string) => Promise<Answer>,
): Promise<Answer> {
  const { notConnected, accessRefused } = connection.problems;
  const [stored] = await latestConnection(database, connection.providerId, userId);
  if (!stored?.refreshToken) throw new notConnected();
  const fresh = freshAccessTokenOf(stored);
  if (fresh) {
    try {
      return await read(fresh);
    } catch (error) {
      if (!(error instanceof accessRefused)) throw error;
    }
  }
  const refreshed = await refreshedAccessToken(database, connection, userId, fresh);
  try {
    return await read(refreshed);
  } catch (error) {
    if (!(error instanceof accessRefused)) throw error;
    await forgetRefusedTokens(database, refreshed, connection.providerId, userId);
    throw new notConnected();
  }
}
