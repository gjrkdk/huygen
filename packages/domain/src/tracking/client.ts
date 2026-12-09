import { and, clients, eq, type Transaction } from "@huygen/db";

export async function findClient(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client;
}

export async function clientDetailsOf(transaction: Transaction, workspaceId: string, clientId: string) {
  const [client] = await transaction
    .select({
      name: clients.name,
      street: clients.street,
      postalCode: clients.postalCode,
      city: clients.city,
      country: clients.country,
    })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), eq(clients.id, clientId)));
  return client!;
}
