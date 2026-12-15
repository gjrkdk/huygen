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
} from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { InvalidInput } from "../invalid-input";
import { isUuid } from "../tracking/project";
import type { Actor } from "./identity";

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

export async function useConnectedApp(database: Database, connection: AppConnection): Promise<AccessLevel | undefined> {
  const [used] = await inWorkspace(database, connection.workspaceId, (transaction) =>
    transaction
      .update(connectedApps)
      .set({ lastUsedAt: sql`now()` })
      .where(ownConnection(connection, connection.clientId))
      .returning({ access: connectedApps.access }),
  );
  return used?.access;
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

export function revokeConnectedApp(database: Database, actor: Actor, id: string) {
  if (!isUuid(id)) throw new ConnectedAppNotFound();
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [revoked] = await transaction
      .delete(connectedApps)
      .where(and(eq(connectedApps.workspaceId, actor.workspaceId), eq(connectedApps.userId, actor.userId), eq(connectedApps.id, id)))
      .returning({ clientId: connectedApps.clientId, access: connectedApps.access });
    if (!revoked) throw new ConnectedAppNotFound();
    await transaction
      .delete(oauthConsents)
      .where(
        and(
          eq(oauthConsents.clientId, revoked.clientId),
          eq(oauthConsents.userId, actor.userId),
          eq(oauthConsents.referenceId, actor.workspaceId),
        ),
      );
    await transaction
      .update(oauthRefreshTokens)
      .set({ revoked: sql`now()` })
      .where(
        and(
          eq(oauthRefreshTokens.clientId, revoked.clientId),
          eq(oauthRefreshTokens.userId, actor.userId),
          eq(oauthRefreshTokens.referenceId, actor.workspaceId),
        ),
      );
    await transaction
      .update(oauthAccessTokens)
      .set({ revoked: sql`now()` })
      .where(
        and(
          eq(oauthAccessTokens.clientId, revoked.clientId),
          eq(oauthAccessTokens.userId, actor.userId),
          eq(oauthAccessTokens.referenceId, actor.workspaceId),
        ),
      );
    await recordAudit(transaction, actor, {
      action: "workspace.app_revoked",
      subjectId: id,
      before: { clientId: revoked.clientId, access: revoked.access },
      after: null,
    });
  });
}
