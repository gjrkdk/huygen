import { asc, clients, eq, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { seesRates } from "../identity/roles";
import { presentedClients, type ClientName, type PresentedClient } from "./client";

export function listClients(database: Database, actor: Actor): Promise<PresentedClient[] | ClientName[]> {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    if (!seesRates(actor)) {
      return transaction
        .select({ id: clients.id, name: clients.name })
        .from(clients)
        .where(eq(clients.workspaceId, actor.workspaceId))
        .orderBy(asc(clients.name), asc(clients.createdAt));
    }
    const rows = await transaction
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, actor.workspaceId))
      .orderBy(asc(clients.name), asc(clients.createdAt));
    return presentedClients(transaction, actor.workspaceId, rows);
  });
}
