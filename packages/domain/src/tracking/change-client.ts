import { and, clients, eq, inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { auditValuesOfClient, validatedClient, type ClientDetails } from "./client";
import { ClientNotFound } from "./client-not-found";
import { isUuid } from "./project";

export async function changeClient(database: Database, actor: Actor, clientId: string, input: ClientDetails) {
  const details = validatedClient(input);
  if (!isUuid(clientId)) throw new ClientNotFound();
  const ofClient = and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, clientId));
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select().from(clients).where(ofClient).for("update");
    if (!before) throw new ClientNotFound();
    const [after] = await transaction.update(clients).set(details).where(ofClient).returning();
    await recordAudit(transaction, actor, {
      action: "client.changed",
      subjectId: clientId,
      before: auditValuesOfClient(before),
      after: auditValuesOfClient(after!),
    });
    return after!;
  });
}
