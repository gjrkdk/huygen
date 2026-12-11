import { asc, clients, eq, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { presentedClients } from "./client";

export function listClients(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const rows = await transaction
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, actor.workspaceId))
      .orderBy(asc(clients.name), asc(clients.createdAt));
    return presentedClients(transaction, actor.workspaceId, rows);
  });
}
