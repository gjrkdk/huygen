import { and, clients, eq, inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { draftsFollowTheirClientsTaxTreatment } from "../billing/follow-tax-treatment";
import type { Actor } from "../identity/identity";
import { checkClientVat, noVatCheck, storedVatCheckOf } from "./check-client-vat";
import { auditValuesOfClient, validatedClient, withSuggestedTaxTreatment, type ClientDetails } from "./client";
import { ClientNotFound } from "./client-not-found";
import { isUuid } from "./project";
import type { CheckVat, VatWarning } from "./vat-check";

export async function changeClient(database: Database, actor: Actor, clientId: string, input: ClientDetails, checkVat?: CheckVat) {
  const details = validatedClient(input);
  if (!isUuid(clientId)) throw new ClientNotFound();
  const ofClient = and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, clientId));
  const changed = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select().from(clients).where(ofClient).for("update");
    if (!before) throw new ClientNotFound();
    const checkNoLongerApplies = before.vatNumber !== details.vatNumber || before.country !== details.country;
    const [after] = await transaction
      .update(clients)
      .set(checkNoLongerApplies ? { ...details, ...noVatCheck } : details)
      .where(ofClient)
      .returning();
    await recordAudit(transaction, actor, {
      action: "client.changed",
      subjectId: clientId,
      before: auditValuesOfClient(before),
      after: auditValuesOfClient(after!),
    });
    if (checkNoLongerApplies && storedVatCheckOf(before)) {
      await recordAudit(transaction, actor, {
        action: "client.vat_checked",
        subjectId: clientId,
        before: storedVatCheckOf(before),
        after: null,
      });
    }
    await draftsFollowTheirClientsTaxTreatment(transaction, actor, clientId);
    return { client: after!, checkNoLongerApplies };
  });
  if (!checkVat || !changed.checkNoLongerApplies) {
    return withSuggestedTaxTreatment(database, actor, { ...changed.client, vatWarning: null as VatWarning | null });
  }
  return checkClientVat(database, actor, clientId, checkVat);
}
