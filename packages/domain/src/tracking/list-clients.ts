import { asc, clients, eq, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { suggestedTaxTreatmentOf, workspaceCountryOf } from "./client";

export function listClients(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const workspaceCountry = await workspaceCountryOf(transaction, actor.workspaceId);
    const rows = await transaction
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, actor.workspaceId))
      .orderBy(asc(clients.name), asc(clients.createdAt));
    return rows.map((client) => ({ ...client, suggestedTaxTreatment: suggestedTaxTreatmentOf(workspaceCountry, client) }));
  });
}
