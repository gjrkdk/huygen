import { eq, inWorkspace, workspaces, type Database } from "@huygen/db";
import type { Actor } from "./identity";

export async function getWorkspace(database: Database, actor: Actor) {
  const [workspace] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .select({ id: workspaces.id, createdAt: workspaces.createdAt, companyName: workspaces.companyName, country: workspaces.country })
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId)),
  );
  return workspace!;
}
