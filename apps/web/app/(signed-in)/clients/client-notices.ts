import { decimalsOf, formatTaxTreatment } from "@huygen/api/format";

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

export interface CurrencyChange {
  rates: number;
  unbilledTimeEntries: number;
  drafts: number;
}

function counted(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function currencyChangeSentence(from: string, currency: string, { rates, unbilledTimeEntries, drafts }: CurrencyChange) {
  const question = `Change the currency to ${currency}?`;
  const sameNumbers = decimalsOf(currency) < decimalsOf(from) ? `the same numbers, rounded to whole ${currency}` : "the same numbers";
  if (rates + unbilledTimeEntries + drafts === 0) return `${question} No rates, unbilled time entries or open drafts change with it.`;
  const changing = [
    counted(rates, "rate", "rates"),
    counted(unbilledTimeEntries, "unbilled time entry", "unbilled time entries"),
    counted(drafts, "open draft", "open drafts"),
  ];
  return `${question} ${changing.slice(0, -1).join(", ")} and ${changing.at(-1)} change to ${currency} with ${sameNumbers}: nothing is converted.`;
}
