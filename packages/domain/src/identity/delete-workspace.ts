import { eq, inWorkspace, members, sessions, workspaces, type Database, type Transaction } from "@huygen/db";
import { rejectInvalid } from "../invalid-input";
import { endGrantsOfWorkspace } from "./connected-apps";
import { Forbidden, type Actor } from "./identity";
import { activeMembership } from "./person";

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
    .where(activeMembership(actor.workspaceId, actor.userId));
  if (!workspace || membership?.role !== "owner") throw new Forbidden(onlyTheOwner);
  return workspace.name ?? unnamedWorkspaceName;
}

export async function deleteWorkspace(database: Database, actor: Actor, { name }: WorkspaceDeletion) {
  if (actor.role !== "owner") throw new Forbidden(onlyTheOwner);
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const workspaceName = await lockedWorkspaceOfOwner(transaction, actor);
    rejectInvalid<keyof WorkspaceDeletion>({
      name: name.trim() === workspaceName ? undefined : `Type the name of the workspace, ${workspaceName}, to delete it.`,
    });
    await removeWorkspace(transaction, actor.workspaceId);
  });
}

export async function removeWorkspace(transaction: Transaction, workspaceId: string) {
  await endGrantsOfWorkspace(transaction, workspaceId);
  await transaction.update(sessions).set({ currentWorkspaceId: null }).where(eq(sessions.currentWorkspaceId, workspaceId));
  await transaction.delete(workspaces).where(eq(workspaces.id, workspaceId));
}
