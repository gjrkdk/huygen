import { clients, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { validatedClient, type ClientDetails } from "./client";

export type NewClient = ClientDetails;

export async function addClient(database: Database, actor: Actor, input: NewClient) {
  const client = validatedClient(input);
  const [added] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .insert(clients)
      .values({ ...client, workspaceId: actor.workspaceId })
      .returning(),
  );
  return added!;
}
