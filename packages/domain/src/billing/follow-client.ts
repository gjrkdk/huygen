import type { Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import { defaultVatRateOf } from "../identity/workspace-settings";
import { currencyOfClient, languageOfClient, taxTreatmentOfClient } from "../tracking/client";
import { existingDraft } from "./get-invoice";
import { lineAuditValuesOf, taxAuditValuesOf, withCurrency, withLanguage, withTaxTreatment, type IdentifiedDraft } from "./invoice";
import { draftIdsOf, saveInvoice } from "./invoice-store";

async function underItsClientsTaxTreatment(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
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

async function inItsClientsLanguage(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
  const followed = withLanguage(draft, await languageOfClient(transaction, actor.workspaceId, draft.client.id));
  if (followed === draft) return draft;
  await saveInvoice(transaction, actor, followed);
  await recordAudit(transaction, actor, {
    action: "invoice.language_changed",
    subjectId: followed.id,
    before: { language: draft.language },
    after: { language: followed.language },
  });
  return followed;
}

async function inItsClientsCurrency(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
  const followed = withCurrency(draft, await currencyOfClient(transaction, actor.workspaceId, draft.client.id));
  if (followed === draft) return draft;
  await saveInvoice(transaction, actor, followed);
  await recordAudit(transaction, actor, {
    action: "invoice.currency_changed",
    subjectId: followed.id,
    before: currencyAuditValuesOf(draft),
    after: currencyAuditValuesOf(followed),
  });
  return followed;
}

function currencyAuditValuesOf({ currency, lines, totals }: IdentifiedDraft) {
  return { currency, lines: lines.map(lineAuditValuesOf), totals };
}

export async function draftAsItsClientHasIt(transaction: Transaction, workspaceId: string, draft: IdentifiedDraft) {
  const inCurrency = withCurrency(draft, await currencyOfClient(transaction, workspaceId, draft.client.id));
  const treated = withTaxTreatment(
    inCurrency,
    await taxTreatmentOfClient(transaction, workspaceId, draft.client.id),
    await defaultVatRateOf(transaction, workspaceId),
  );
  return withLanguage(treated, await languageOfClient(transaction, workspaceId, draft.client.id));
}

export async function saveDraftAsItsClientHasIt(transaction: Transaction, actor: Actor, draft: IdentifiedDraft) {
  const inCurrency = await inItsClientsCurrency(transaction, actor, draft);
  return inItsClientsLanguage(transaction, actor, await underItsClientsTaxTreatment(transaction, actor, inCurrency));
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
