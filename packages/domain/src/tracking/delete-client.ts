import { and, clients, eq, inWorkspace, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { allowWhileReadOnly } from "../identity/read-only-workspace";
import { storedVatCheckOf } from "./check-client-vat";
import { auditValuesOfClient } from "./client";
import { ClientInUse } from "./client-in-use";
import { ClientNotFound } from "./client-not-found";
import { clientsInUse, removeClients } from "./client-removal";
import { forgetImportedRecord } from "./import/forget-imported-record";
import { oneImportAtATime } from "./import/import-lock";
import { isUuid } from "./project";

async function lockedClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select()
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)))
    .for("update");
  if (!client) throw new ClientNotFound();
  return client;
}

async function refuseWhileInUse(transaction: Transaction, workspaceId: string, clientId: string) {
  const { withProjects, withInvoices } = await clientsInUse(transaction, workspaceId, [clientId]);
  const use = { projects: withProjects.length > 0, invoices: withInvoices.length > 0 };
  if (use.projects || use.invoices) throw new ClientInUse(use);
}

export async function deleteClient(database: Database, actor: Actor, clientId: string) {
  refuseUnlessAdmin(actor, "clients");
  if (!isUuid(clientId)) throw new ClientNotFound();
  const { workspaceId } = actor;
  await inWorkspace(database, workspaceId, async (transaction) => {
    allowWhileReadOnly(transaction);
    await oneImportAtATime(transaction, workspaceId);
    const before = await lockedClient(transaction, workspaceId, clientId);
    await refuseWhileInUse(transaction, workspaceId, clientId);
    await forgetImportedRecord(transaction, workspaceId, "client", clientId);
    await removeClients(transaction, workspaceId, [clientId]);
    await recordAudit(transaction, actor, {
      action: "client.deleted",
      subjectId: clientId,
      before: { ...auditValuesOfClient(before), vatCheck: storedVatCheckOf(before) },
      after: null,
    });
  });
}
