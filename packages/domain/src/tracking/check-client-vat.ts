import { and, clients, eq, inWorkspace, workspaces, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { withTaxTreatments } from "./client";
import { ClientNotFound } from "./client-not-found";
import { isUuid } from "./project";
import { checkedWithoutThrowing, vatCheckRequestOf, type CheckVat, type VatWarning } from "./vat-check";

type ClientRow = typeof clients.$inferSelect;

export function storedVatCheckOf(client: ClientRow) {
  if (client.vatValid === null) return null;
  return {
    valid: client.vatValid,
    checkedAt: client.vatCheckedAt,
    consultationNumber: client.vatConsultationNumber,
    name: client.vatRegisteredName,
    address: client.vatRegisteredAddress,
  };
}

export const noVatCheck = {
  vatValid: null,
  vatCheckedAt: null,
  vatConsultationNumber: null,
  vatRegisteredName: null,
  vatRegisteredAddress: null,
};

export async function checkClientVat(database: Database, actor: Actor, clientId: string, checkVat: CheckVat) {
  refuseUnlessAdmin(actor, "clients");
  return withTaxTreatments(database, actor, await clientAfterVatCheck(database, actor, clientId, checkVat));
}

async function clientAfterVatCheck(database: Database, actor: Actor, clientId: string, checkVat: CheckVat) {
  if (!isUuid(clientId)) throw new ClientNotFound();
  const ofClient = and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, clientId));
  const found = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [client] = await transaction.select().from(clients).where(ofClient);
    const [workspace] = await transaction
      .select({ country: workspaces.country, vatNumber: workspaces.vatNumber })
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId));
    return { client, request: client ? vatCheckRequestOf(workspace!, client) : null };
  });
  if (!found.client) throw new ClientNotFound();
  if (!found.request) return { ...found.client, vatWarning: null as VatWarning | null };

  const result = await checkedWithoutThrowing(checkVat, found.request);
  if (result.outcome === "unavailable") return { ...found.client, vatWarning: "vat_unavailable" as VatWarning | null };

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const stillTheSame = and(
      ofClient,
      eq(clients.country, found.client!.country),
      found.client!.vatNumber === null ? undefined : eq(clients.vatNumber, found.client!.vatNumber),
    );
    const [before] = await transaction.select().from(clients).where(stillTheSame).for("update");
    if (!before) return { ...found.client!, vatWarning: null as VatWarning | null };
    const [after] = await transaction
      .update(clients)
      .set({
        vatValid: result.outcome === "valid",
        vatCheckedAt: new Date(),
        vatConsultationNumber: result.consultationNumber,
        vatRegisteredName: result.name,
        vatRegisteredAddress: result.address,
      })
      .where(stillTheSame)
      .returning();
    await recordAudit(transaction, actor, {
      action: "client.vat_checked",
      subjectId: clientId,
      before: storedVatCheckOf(before),
      after: storedVatCheckOf(after!),
    });
    return { ...after!, vatWarning: (result.outcome === "invalid" ? "vat_invalid" : null) as VatWarning | null };
  });
}
