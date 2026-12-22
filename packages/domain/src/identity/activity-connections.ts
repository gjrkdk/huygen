import { accounts, and, ne, type Database, type SQL } from "@huygen/db";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { ActivityAccessRefused, ActivityUnavailable, NoActivitySourceConnected, type ProviderActivity, type ReadActivity } from "../tracking/activity/activity-source";
import { gitHubAccountWithoutAddress, gitHubTokenUrl } from "./github-account";
import { revokeEveryGrant } from "./grant-revocation";
import { connectionOfUser, connectionStatusOf, readThroughConnection, storedTokens, type ConnectionStatus, type ProviderConnection } from "./provider-connection";
import { providerNames, type ProviderKeys } from "./social-sign-in";

export const connectableActivityProviders = ["github"] as const;

export type ConnectableActivityProvider = (typeof connectableActivityProviders)[number];

export interface ActivityInstallation {
  account: string;
  repositories: "all" | "selected";
}

export type ListInstallations = (accessToken: string) => Promise<ActivityInstallation[]>;

export type InstallationReaders = Record<ConnectableActivityProvider, ListInstallations>;

export type ActivityReaders = Record<ConnectableActivityProvider, ReadActivity>;

export interface ActivityConnection {
  provider: ConnectableActivityProvider;
  status: ConnectionStatus;
  installations: ActivityInstallation[] | null;
  installUrl: string;
}

export interface GitHubApp {
  keys: ProviderKeys;
  slug: string;
}

export class ConnectionNotSetUp extends Error {
  constructor(provider: ConnectableActivityProvider) {
    super(`Connecting ${providerNames[provider]} for suggestions is not set up on this server.`);
  }
}

export function activityProviderIdOf(provider: ConnectableActivityProvider) {
  return `${provider}-activity`;
}

export function activityProviderOfProviderId(providerId: string): ConnectableActivityProvider | undefined {
  return connectableActivityProviders.find((provider) => activityProviderIdOf(provider) === providerId);
}

const gitHubProviderId = activityProviderIdOf("github");

export function gitHubActivityOAuthProvider(keys: ProviderKeys): GenericOAuthConfig {
  return {
    providerId: gitHubProviderId,
    ...keys,
    authorizationUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: gitHubTokenUrl,
    scopes: ["offline_access"],
    prompt: "select_account",
    getUserInfo: gitHubAccountWithoutAddress,
    disableSignUp: true,
    disableImplicitSignUp: true,
  };
}

function gitHubConnection(keys: ProviderKeys): ProviderConnection {
  return {
    providerId: gitHubProviderId,
    tokenUrl: gitHubTokenUrl,
    keys,
    problems: { notConnected: NoActivitySourceConnected, unavailable: ActivityUnavailable, accessRefused: ActivityAccessRefused },
  };
}

export async function gitHubConnectionOf(database: Database, { keys, slug }: GitHubApp, userId: string, list: ListInstallations): Promise<ActivityConnection> {
  const installations = await readThroughConnection(database, gitHubConnection(keys), userId, list).catch((error: unknown) => {
    if (error instanceof NoActivitySourceConnected || error instanceof ActivityUnavailable) return null;
    throw error;
  });
  return {
    provider: "github",
    status: await connectionStatusOf(database, gitHubProviderId, userId),
    installations,
    installUrl: `https://github.com/apps/${slug}/installations/new`,
  };
}

export function connectedGitHubActivity(database: Database, { keys }: GitHubApp, read: ReadActivity): ProviderActivity {
  return {
    provider: "github",
    momentsOf: (userId, range) => readThroughConnection(database, gitHubConnection(keys), userId, (accessToken) => read(accessToken, range)),
  };
}

async function removeConnections(database: Database, keys: ProviderKeys, userId: string, ...narrowedTo: SQL[]) {
  const removed = await database
    .delete(accounts)
    .where(and(connectionOfUser(gitHubProviderId, userId), ...narrowedTo))
    .returning(storedTokens);
  await revokeEveryGrant(
    removed.map((tokens) => ({ provider: "github", tokens })),
    { github: keys },
  );
}

export function disconnectGitHub(database: Database, keys: ProviderKeys, userId: string) {
  return removeConnections(database, keys, userId);
}

export function replaceEarlierGitHubConnections(database: Database, keys: ProviderKeys, connected: { id: string; userId: string }) {
  return removeConnections(database, keys, connected.userId, ne(accounts.id, connected.id));
}
