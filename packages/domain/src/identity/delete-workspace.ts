import {
  and,
  eq,
  inWorkspace,
  isNull,
  members,
  oauthAccessTokens,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  sessions,
  workspaces,
  type Database,
  type Transaction,
} from "@huygen/db";
import { rejectInvalid } from "../invalid-input";
import { Forbidden, type Actor } from "./identity";

export interface WorkspaceDeletion {
  name: string;
}

const onlyTheOwner = "Only the owner deletes the workspace.";

export const unnamedWorkspaceName = "Unnamed workspace";

async function lockedWorkspaceOfOwner(transaction: Transaction, actor: Actor) {
  const [workspace] = await transaction
    .select({ name: workspaces.companyName })
    .from(workspaces)
    .where(eq(workspaces.id, actor.workspaceId))
    .for("update");
  const [membership] = await transaction
    .select({ role: members.role })
    .from(members)
    .where(and(eq(members.workspaceId, actor.workspaceId), eq(members.userId, actor.userId), isNull(members.endedAt)));
  if (!workspace || membership?.role !== "owner") throw new Forbidden(onlyTheOwner);
  return workspace.name ?? unnamedWorkspaceName;
}

async function endAppGrants(transaction: Transaction, workspaceId: string) {
  await transaction.delete(oauthConsents).where(eq(oauthConsents.referenceId, workspaceId));
  await transaction.delete(oauthAccessTokens).where(eq(oauthAccessTokens.referenceId, workspaceId));
  await transaction.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.referenceId, workspaceId));
  await transaction.delete(oauthClients).where(eq(oauthClients.referenceId, workspaceId));
}

export async function deleteWorkspace(database: Database, actor: Actor, { name }: WorkspaceDeletion) {
  if (actor.role !== "owner") throw new Forbidden(onlyTheOwner);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const workspaceName = await lockedWorkspaceOfOwner(transaction, actor);
    rejectInvalid<keyof WorkspaceDeletion>({
      name: name.trim() === workspaceName ? undefined : `Type the name of the workspace, ${workspaceName}, to delete it.`,
    });
    await endAppGrants(transaction, actor.workspaceId);
    await transaction.update(sessions).set({ currentWorkspaceId: null }).where(eq(sessions.currentWorkspaceId, actor.workspaceId));
    await transaction.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
  });
}
