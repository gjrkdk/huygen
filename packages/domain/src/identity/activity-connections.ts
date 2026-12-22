import { accounts, and, ne, type Database, type SQL } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import {
  ActivityAccessRefused,
  activityProviders,
  ActivityUnavailable,
  NoActivitySourceConnected,
  type ActivityProvider,
  type ProviderActivity,
  type ReadActivity,
} from "../tracking/activity/activity-source";
import type { KeptActivity } from "../tracking/activity/kept-activity";
import { gitHubAccountWithoutAddress, gitHubTokenUrl } from "./github-account";
import { revokeEveryGrant } from "./grant-revocation";
import { linearAccountWithoutAddress, linearTokenUrl } from "./linear-account";
import { connectionOfUser, connectionStatusOf, readThroughConnection, storedTokens, type ConnectionStatus, type ProviderConnection } from "./provider-connection";
import { providerNames, type ProviderKeys } from "./social-sign-in";

export interface ActivityInstallation {
  account: string;
  repositories: "all" | "selected";
}

export type ListInstallations = (accessToken: string) => Promise<ActivityInstallation[]>;

export type InstallationReaders = Record<"github", ListInstallations>;

export type ActivityReaders = Record<ActivityProvider, ReadActivity>;

export interface GitHubConnection {
  provider: "github";
  status: ConnectionStatus;
  installations: ActivityInstallation[] | null;
  installUrl: string;
}

export interface LinearConnection {
  provider: "linear";
  status: ConnectionStatus;
}

export type ActivityConnection = GitHubConnection | LinearConnection;

export interface GitHubApp {
  keys: ProviderKeys;
  slug: string;
}

export interface ActivitySetUp {
  github: GitHubApp | null;
  linear: ProviderKeys | null;
}

export class ConnectionNotSetUp extends Error {
  constructor(provider: ActivityProvider) {
    super(`Connecting ${providerNames[provider]} for suggestions is not set up on this server.`);
  }
}

const activityOAuth: Record<ActivityProvider, Omit<GenericOAuthConfig, "providerId" | "clientId" | "clientSecret" | "tokenUrl"> & { tokenUrl: string }> = {
  github: {
    authorizationUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: gitHubTokenUrl,
    scopes: ["offline_access"],
    prompt: "select_account",
    getUserInfo: gitHubAccountWithoutAddress,
  },
  linear: {
    authorizationUrl: "https://linear.app/oauth/authorize",
    tokenUrl: linearTokenUrl,
    scopes: ["read"],
    prompt: "consent",
    getUserInfo: linearAccountWithoutAddress,
  },
};

export function activityProviderIdOf(provider: ActivityProvider) {
  return `${provider}-activity`;
}

export function activityProviderOfProviderId(providerId: string): ActivityProvider | undefined {
  return activityProviders.find((provider) => activityProviderIdOf(provider) === providerId);
}

export function activityKeysOf({ github, linear }: ActivitySetUp, provider: ActivityProvider) {
  return { github: github?.keys ?? null, linear }[provider];
}

export function activityOAuthProviders(setUp: ActivitySetUp): GenericOAuthConfig[] {
  return activityProviders.flatMap((provider) => {
    const keys = activityKeysOf(setUp, provider);
    return keys ? [{ providerId: activityProviderIdOf(provider), ...keys, ...activityOAuth[provider], disableSignUp: true, disableImplicitSignUp: true }] : [];
  });
}

function connectionTo(provider: ActivityProvider, keys: ProviderKeys): ProviderConnection {
  return {
    providerId: activityProviderIdOf(provider),
    tokenUrl: activityOAuth[provider].tokenUrl,
    keys,
    problems: { notConnected: NoActivitySourceConnected, unavailable: ActivityUnavailable, accessRefused: ActivityAccessRefused },
  };
}

async function readOrNull<Answer>(database: Database, connection: ProviderConnection, userId: string, read: (accessToken: string) => Promise<Answer>) {
  return readThroughConnection(database, connection, userId, read).catch((error: unknown) => {
    if (error instanceof NoActivitySourceConnected || error instanceof ActivityUnavailable) return null;
    throw error;
  });
}

async function gitHubConnectionOf(database: Database, { keys, slug }: GitHubApp, userId: string, list: ListInstallations): Promise<GitHubConnection> {
  const connection = connectionTo("github", keys);
  const installations = await readOrNull(database, connection, userId, list);
  return {
    provider: "github",
    status: await connectionStatusOf(database, connection.providerId, userId),
    installations,
    installUrl: `https://github.com/apps/${slug}/installations/new`,
  };
}

async function refreshWhenExpired(database: Database, connection: ProviderConnection, userId: string) {
  await readOrNull(database, connection, userId, async () => null);
}

async function linearConnectionOf(database: Database, keys: ProviderKeys, userId: string): Promise<LinearConnection> {
  const connection = connectionTo("linear", keys);
  await refreshWhenExpired(database, connection, userId);
  return { provider: "linear", status: await connectionStatusOf(database, connection.providerId, userId) };
}

export function activityConnectionsOf(database: Database, { github, linear }: ActivitySetUp, userId: string, installations: InstallationReaders): Promise<ActivityConnection[]> {
  return Promise.all([
    ...(github ? [gitHubConnectionOf(database, github, userId, installations.github)] : []),
    ...(linear ? [linearConnectionOf(database, linear, userId)] : []),
  ]);
}

export function connectedActivities(database: Database, setUp: ActivitySetUp, readers: ActivityReaders): ProviderActivity[] {
  return activityProviders.flatMap((provider) => {
    const keys = activityKeysOf(setUp, provider);
    if (!keys) return [];
    const connection = connectionTo(provider, keys);
    return [
      {
        provider,
        momentsOf: (userId, range) => readThroughConnection(database, connection, userId, (accessToken) => readers[provider](accessToken, range)),
      },
    ];
  });
}

async function removeConnections(database: Database, kept: KeptActivity, provider: ActivityProvider, keys: ProviderKeys, userId: string, ...narrowedTo: SQL[]) {
  const removed = await database
    .delete(accounts)
    .where(and(connectionOfUser(activityProviderIdOf(provider), userId), ...narrowedTo))
    .returning(storedTokens);
  kept.forget(userId);
  await revokeEveryGrant(
    removed.map((tokens) => ({ provider, tokens })),
    { [provider]: keys },
  );
}

export function disconnectActivity(database: Database, kept: KeptActivity, provider: ActivityProvider, keys: ProviderKeys, userId: string) {
  return removeConnections(database, kept, provider, keys, userId);
}

export async function replaceEarlierConnections(database: Database, kept: KeptActivity, setUp: ActivitySetUp, connected: { id: string; userId: string; providerId: string }) {
  const provider = activityProviderOfProviderId(connected.providerId);
  const keys = provider && activityKeysOf(setUp, provider);
  if (keys) await removeConnections(database, kept, provider, keys, connected.userId, ne(accounts.id, connected.id));
}
