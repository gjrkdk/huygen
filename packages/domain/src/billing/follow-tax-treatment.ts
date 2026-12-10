import type { Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { taxTreatmentOfClient } from "../tracking/client";
import { existingDraft } from "./get-invoice";
import { taxAuditValuesOf, withTaxTreatment, type IdentifiedDraft } from "./invoice";
import { draftIdsOf, saveInvoice } from "./invoice-store";

export async function draftFollowingItsClient(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
  const { workspaceId } = actor;
  const treatment = await taxTreatmentOfClient(transaction, workspaceId, draft.client.id);
  const followed = withTaxTreatment(draft, treatment, await defaultVatRateOf(transaction, workspaceId));
  if (followed === draft) return draft;
  await saveInvoice(transaction, actor, followed);
  await recordAudit(transaction, actor, {
    action: "invoice.tax_treatment_changed",
    subjectId: followed.id,
    before: taxAuditValuesOf(draft),
    after: taxAuditValuesOf(followed),
  });
  return followed;
}

export async function draftsFollowTheirClientsTaxTreatment(transaction: Transaction, actor: Actor, clientId?: string) {
  for (const draftId of await draftIdsOf(transaction, actor.workspaceId, clientId)) {
    await draftFollowingItsClient(transaction, actor, await existingDraft(transaction, actor.workspaceId, draftId));
  }
}
