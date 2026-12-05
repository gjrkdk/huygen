import { asc, clients, eq, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";

export function listClients(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, actor.workspaceId))
      .orderBy(asc(clients.name), asc(clients.createdAt)),
  );
}
