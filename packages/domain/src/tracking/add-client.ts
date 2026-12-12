import { clients, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { languageOfNewClientIn } from "../identity/workspace-settings";
import { checkClientVat } from "./check-client-vat";
import { validatedClient, withTaxTreatments, type ClientDetails } from "./client";
import type { CheckVat, VatWarning } from "./vat-check";

export type NewClient = ClientDetails;

export async function addClient(database: Database, actor: Actor, input: NewClient, checkVat?: CheckVat) {
  const client = validatedClient(input);
  const [added] = await inWorkspace(database, actor.workspaceId, async (transaction) =>
    transaction
      .insert(clients)
      .values({
        ...client,
        language: client.language ?? (await languageOfNewClientIn(transaction, actor.workspaceId)),
        workspaceId: actor.workspaceId,
      })
      .returning(),
  );
  if (!checkVat) return withTaxTreatments(database, actor, { ...added!, vatWarning: null as VatWarning | null });
  return checkClientVat(database, actor, added!.id, checkVat);
}
