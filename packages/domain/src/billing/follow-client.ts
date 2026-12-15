import type { Transaction } from "@huygen/db";
import { recordAudit, type AuditChange } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { currencyOfClient, languageOfClient, taxTreatmentOfClient } from "../tracking/client";
import { existingDraft } from "./get-invoice";
import { lineAuditValuesOf, taxAuditValuesOf, withCurrency, withLanguage, withTaxTreatment, type IdentifiedDraft } from "./invoice";
import { draftIdsOf, saveInvoice } from "./invoice-store";

interface FollowStep {
  follow(transaction: Transaction, workspaceId: string, draft: IdentifiedDraft): Promise<IdentifiedDraft>;
  audit(before: IdentifiedDraft, after: IdentifiedDraft): Omit<AuditChange, "subjectId">;
}

function currencyAuditValuesOf({ currency, lines, totals }: IdentifiedDraft) {
  return { currency, lines: lines.map(lineAuditValuesOf), totals };
}

const inItsClientsCurrency: FollowStep = {
  follow: async (transaction, workspaceId, draft) => withCurrency(draft, await currencyOfClient(transaction, workspaceId, draft.client.id)),
  audit: (before, after) => ({ action: "invoice.currency_changed", before: currencyAuditValuesOf(before), after: currencyAuditValuesOf(after) }),
};

const underItsClientsTaxTreatment: FollowStep = {
  follow: async (transaction, workspaceId, draft) =>
    withTaxTreatment(
      draft,
      await taxTreatmentOfClient(transaction, workspaceId, draft.client.id),
      await defaultVatRateOf(transaction, workspaceId),
    ),
  audit: (before, after) => ({ action: "invoice.tax_treatment_changed", before: taxAuditValuesOf(before), after: taxAuditValuesOf(after) }),
};

const inItsClientsLanguage: FollowStep = {
  follow: async (transaction, workspaceId, draft) => withLanguage(draft, await languageOfClient(transaction, workspaceId, draft.client.id)),
  audit: (before, after) => ({ action: "invoice.language_changed", before: { language: before.language }, after: { language: after.language } }),
};

const followSteps = [inItsClientsCurrency, underItsClientsTaxTreatment, inItsClientsLanguage];

export async function draftAsItsClientHasIt(transaction: Transaction, workspaceId: string, draft: IdentifiedDraft) {
  let followed = draft;
  for (const step of followSteps) followed = await step.follow(transaction, workspaceId, followed);
  return followed;
}

export async function saveDraftAsItsClientHasIt(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
  let followed = draft;
  for (const step of followSteps) {
    const next = await step.follow(transaction, actor.workspaceId, followed);
    if (next !== followed) {
      await saveInvoice(transaction, actor, next);
      await recordAudit(transaction, actor, { subjectId: next.id, ...step.audit(followed, next) });
    }
    followed = next;
  }
  return followed;
}

async function saveDraftsAsTheirClientsHaveThem(transaction: Transaction, actor: Actor, draftIds: string[]) {
  for (const draftId of draftIds) {
    await saveDraftAsItsClientHasIt(transaction, actor, await existingDraft(transaction, actor.workspaceId, draftId));
  }
}

export async function draftsOfClientFollowIt(transaction: Transaction, actor: Actor, clientId: string) {
  await saveDraftsAsTheirClientsHaveThem(transaction, actor, await draftIdsOf(transaction, actor.workspaceId, clientId));
}

export async function allDraftsFollowTheirClients(transaction: Transaction, actor: Actor) {
  await saveDraftsAsTheirClientsHaveThem(transaction, actor, await draftIdsOf(transaction, actor.workspaceId));
}
