import { and, clients, eq, inArray, invoices, projects, type Transaction } from "@huygen/db";

export async function clientsInUse(transaction: Transaction, workspaceId: string, ids: string[]) {
  const withProjects = await transaction
    .selectDistinct({ id: projects.clientId })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.clientId, ids)));
  const withInvoices = await transaction
    .selectDistinct({ id: invoices.clientId })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, workspaceId), inArray(invoices.clientId, ids)));
  return { withProjects, withInvoices };
}

export async function removeClients(transaction: Transaction, workspaceId: string, ids: string[]) {
  const deleted = await transaction
    .delete(clients)
    .where(and(eq(clients.workspaceId, workspaceId), inArray(clients.id, ids)))
    .returning({ id: clients.id });
  return deleted.length;
}
