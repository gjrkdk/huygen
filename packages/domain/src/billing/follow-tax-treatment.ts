import type { Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { taxTreatmentOfClient } from "../tracking/client";
import { existingDraft } from "./get-invoice";
import { taxAuditValuesOf, withTaxTreatment } from "./invoice";
import { draftIdsOf, saveInvoice } from "./invoice-store";

export async function draftsFollowTheirClientsTaxTreatment(transaction: Transaction, actor: Actor, clientId?: string) {
  const { workspaceId } = actor;
  const standardRate = await defaultVatRateOf(transaction, workspaceId);
  for (const draftId of await draftIdsOf(transaction, workspaceId, clientId)) {
    const before = await existingDraft(transaction, workspaceId, draftId);
    const after = withTaxTreatment(before, await taxTreatmentOfClient(transaction, workspaceId, before.client.id), standardRate);
    if (after === before) continue;
    await saveInvoice(transaction, actor, after);
    await recordAudit(transaction, actor, {
      action: "invoice.tax_treatment_changed",
      subjectId: after.id,
      before: taxAuditValuesOf(before),
      after: taxAuditValuesOf(after),
    });
  }
}
