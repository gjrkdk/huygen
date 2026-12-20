import { clients, inWorkspace, type Database } from "@huygen/db";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { recordAudit } from "../audit/record-audit";
import { newClientDefaultsIn } from "../identity/workspace-settings";
import { noPlanLimits, refuseClientsBeyondTheFreePlan } from "../identity/free-plan-limits";
import type { PlanQuery } from "../identity/workspace-plan";
import { checkClientVat } from "./check-client-vat";
import { auditValuesOfClient, validatedClient, withTaxTreatments, type ClientDetails } from "./client";
import type { CheckVat, VatWarning } from "./vat-check";

export type NewClient = ClientDetails;

export async function addClient(database: Database, actor: Actor, input: NewClient, checkVat?: CheckVat, plan: PlanQuery = noPlanLimits) {
  refuseUnlessAdmin(actor, "clients");
  const client = validatedClient(input);
  const added = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseClientsBeyondTheFreePlan(transaction, actor, 1, plan);
    const defaults = await newClientDefaultsIn(transaction, actor.workspaceId);
    const [inserted] = await transaction
      .insert(clients)
      .values({
        ...client,
        language: client.language ?? defaults.language,
        currency: client.currency ?? defaults.currency,
        workspaceId: actor.workspaceId,
      })
      .returning();
    await recordAudit(transaction, actor, {
      action: "client.added",
      subjectId: inserted!.id,
      before: null,
      after: auditValuesOfClient(inserted!),
    });
    return inserted;
  });
  if (!checkVat) return withTaxTreatments(database, actor, { ...added!, vatWarning: null as VatWarning | null });
  return checkClientVat(database, actor, added!.id, checkVat);
}
