import { formatTaxTreatment } from "@huygen/api/format";

type Treatment = { kind: Parameters<typeof formatTaxTreatment>[0]["kind"] };

export function taxTreatmentSentence({ fixedTaxTreatment, suggestedTaxTreatment }: { fixedTaxTreatment: Treatment | null; suggestedTaxTreatment: Treatment }) {
  const follow = "Drafts of this client follow it.";
  if (!fixedTaxTreatment) return `Suggested tax treatment: ${formatTaxTreatment(suggestedTaxTreatment)}. ${follow}`;
  const fixed = `Fixed tax treatment: ${formatTaxTreatment(fixedTaxTreatment)}`;
  if (fixedTaxTreatment.kind === suggestedTaxTreatment.kind) return `${fixed}. ${follow}`;
  return `${fixed}, instead of the suggested ${formatTaxTreatment(suggestedTaxTreatment)}. ${follow}`;
}

export function vatCheckNotice(viesChecksApply: boolean) {
  return viesChecksApply ? null : "VAT numbers are checked in VIES only for workspaces in the EU.";
}
