import {
  and,
  asc,
  connectedApps,
  eq,
  inWorkspace,
  oauthAccessTokens,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  sql,
  workspaces,
  type AccessLevel,
  type Database,
  type Transaction,
} from "@huygen/db";
import { allowWhileReadOnly } from "./read-only-workspace";
import { recordAudit } from "../audit/record-audit";
import { InvalidInput } from "../invalid-input";
import { isUuid } from "../tracking/project";
import type { Actor, WorkspaceMember } from "./identity";

export type { AccessLevel };

export interface ConnectedApp {
  id: string;
  name: string;
  workspaceName: string | null;
  access: AccessLevel;
  connectedAt: Date;
  lastUsedAt: Date | null;
}

export interface AppConnection {
  workspaceId: string;
  userId: string;
  clientId: string;
}

export class ConnectedAppNotFound extends Error {
  constructor() {
    super("This app is not connected to the workspace.");
  }
}

export function accessLevelMissing() {
  return new InvalidInput<"access">({ access: "Choose full access or read only." });
}

export function connectApp(database: Database, actor: Actor, clientId: string, access: AccessLevel) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    const [before] = await transaction
      .select({ id: connectedApps.id, access: connectedApps.access })
      .from(connectedApps)
      .where(ownConnection(actor, clientId));
    const [after] = await transaction
      .insert(connectedApps)
      .values({ workspaceId: actor.workspaceId, userId: actor.userId, clientId, access })
      .onConflictDoUpdate({
        target: [connectedApps.workspaceId, connectedApps.userId, connectedApps.clientId],
        set: { access, connectedAt: sql`now()` },
      })
      .returning({ id: connectedApps.id });
    await recordAudit(transaction, actor, {
      action: "workspace.app_connected",
      subjectId: after!.id,
      before: before ? { clientId, access: before.access } : null,
      after: { clientId, access },
    });
  });
}

function ownConnection(actor: Pick<Actor, "workspaceId" | "userId">, clientId: string) {
  return and(
    eq(connectedApps.workspaceId, actor.workspaceId),
    eq(connectedApps.userId, actor.userId),
    eq(connectedApps.clientId, clientId),
  );
}

export interface AppToken extends AppConnection {
  issuedAt: number;
}

function grantedTo(table: typeof oauthConsents | typeof oauthRefreshTokens | typeof oauthAccessTokens, connection: AppConnection) {
  return and(eq(table.clientId, connection.clientId), eq(table.userId, connection.userId), eq(table.referenceId, connection.workspaceId));
}

async function endGrants(transaction: Transaction, connection: AppConnection) {
  await transaction.delete(oauthConsents).where(grantedTo(oauthConsents, connection));
  await transaction.update(oauthRefreshTokens).set({ revoked: sql`now()` }).where(grantedTo(oauthRefreshTokens, connection));
  await transaction.update(oauthAccessTokens).set({ revoked: sql`now()` }).where(grantedTo(oauthAccessTokens, connection));
}

export async function endGrantsOfWorkspace(transaction: Transaction, workspaceId: string) {
  await transaction.delete(oauthConsents).where(eq(oauthConsents.referenceId, workspaceId));
  await transaction.delete(oauthAccessTokens).where(eq(oauthAccessTokens.referenceId, workspaceId));
  await transaction.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.referenceId, workspaceId));
  await transaction.delete(oauthClients).where(eq(oauthClients.referenceId, workspaceId));
}

export async function accessOfAppToken(database: Database, token: AppToken): Promise<{ access: AccessLevel; app: string } | undefined> {
  return inWorkspace(database, token.workspaceId, async (transaction) => {
    const [used] = await transaction
      .update(connectedApps)
      .set({ lastUsedAt: sql`now()` })
      .where(and(ownConnection(token, token.clientId), sql`date_trunc('second', ${connectedApps.connectedAt}) <= to_timestamp(${token.issuedAt})`))
      .returning({ access: connectedApps.access });
    if (used) return { access: used.access, app: await appNameOf(transaction, token.clientId) };
    const [connected] = await transaction.select({ id: connectedApps.id }).from(connectedApps).where(ownConnection(token, token.clientId));
    if (!connected) await endGrants(transaction, token);
    return undefined;
  });
}

async function appNameOf(transaction: Transaction, clientId: string) {
  const [client] = await transaction.select({ name: oauthClients.name }).from(oauthClients).where(eq(oauthClients.clientId, clientId));
  return client?.name ?? clientId;
}

export function listConnectedApps(database: Database, actor: Actor): Promise<ConnectedApp[]> {
  return inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .select({
        id: connectedApps.id,
        name: sql<string>`coalesce(${oauthClients.name}, ${connectedApps.clientId})`,
        workspaceName: workspaces.companyName,
        access: connectedApps.access,
        connectedAt: connectedApps.connectedAt,
        lastUsedAt: connectedApps.lastUsedAt,
      })
      .from(connectedApps)
      .innerJoin(oauthClients, eq(oauthClients.clientId, connectedApps.clientId))
      .innerJoin(workspaces, eq(workspaces.id, connectedApps.workspaceId))
      .where(and(eq(connectedApps.workspaceId, actor.workspaceId), eq(connectedApps.userId, actor.userId)))
      .orderBy(asc(connectedApps.connectedAt), asc(connectedApps.id)),
  );
}

export async function revokeAppsOf(transaction: Transaction, actor: Actor, member: WorkspaceMember) {
  const revoked = await transaction
    .delete(connectedApps)
    .where(and(eq(connectedApps.workspaceId, member.workspaceId), eq(connectedApps.userId, member.userId)))
    .returning({ id: connectedApps.id, clientId: connectedApps.clientId, access: connectedApps.access });
  for (const { id, clientId, access } of revoked) {
    await endGrants(transaction, { ...member, clientId });
    await recordAudit(transaction, actor, { action: "workspace.app_revoked", subjectId: id, before: { clientId, access }, after: null });
  }
}

export function revokeConnectedApp(database: Database, actor: Actor, id: string) {
  if (!isUuid(id)) throw new ConnectedAppNotFound();
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    const [revoked] = await transaction
      .delete(connectedApps)
      .where(and(eq(connectedApps.workspaceId, actor.workspaceId), eq(connectedApps.userId, actor.userId), eq(connectedApps.id, id)))
      .returning({ clientId: connectedApps.clientId, access: connectedApps.access });
    if (!revoked) throw new ConnectedAppNotFound();
    await endGrants(transaction, { ...actor, clientId: revoked.clientId });
    await recordAudit(transaction, actor, {
      action: "workspace.app_revoked",
      subjectId: id,
      before: { clientId: revoked.clientId, access: revoked.access },
      after: null,
    });
  });
}
