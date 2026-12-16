import { and, clients, eq, inWorkspace, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { draftsOfClientFollowIt } from "../billing/follow-client";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { checkClientVat, noVatCheck, storedVatCheckOf } from "./check-client-vat";
import { auditValuesOfClient, validatedClient, withTaxTreatments, type ClientDetails } from "./client";
import { moveRatesAndUnbilledTimeToCurrency } from "./client-currency";
import { ClientNotFound } from "./client-not-found";
import { isUuid } from "./project";
import type { CheckVat, VatWarning } from "./vat-check";

export async function changeClient(database: Database, actor: Actor, clientId: string, input: ClientDetails, checkVat?: CheckVat) {
  refuseUnlessAdmin(actor, "clients");
  const details = validatedClient(input);
  if (!isUuid(clientId)) throw new ClientNotFound();
  const ofClient = and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, clientId));
  const changed = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [before] = await transaction.select().from(clients).where(ofClient).for("update");
    if (!before) throw new ClientNotFound();
    const newCurrency = details.currency === undefined || details.currency === before.currency ? null : details.currency;
    const changedWithCurrency =
      newCurrency && (await moveRatesAndUnbilledTimeToCurrency(transaction, actor.workspaceId, clientId, newCurrency));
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
      after: changedWithCurrency ? { ...auditValuesOfClient(after!), changedWithCurrency } : auditValuesOfClient(after!),
    });
    if (checkNoLongerApplies && storedVatCheckOf(before)) {
      await recordAudit(transaction, actor, {
        action: "client.vat_checked",
        subjectId: clientId,
        before: storedVatCheckOf(before),
        after: null,
      });
    }
    await draftsOfClientFollowIt(transaction, actor, clientId);
    return { client: after!, checkNoLongerApplies };
  });
  if (!checkVat || !changed.checkNoLongerApplies) {
    return withTaxTreatments(database, actor, { ...changed.client, vatWarning: null as VatWarning | null });
  }
  return checkClientVat(database, actor, clientId, checkVat);
}
