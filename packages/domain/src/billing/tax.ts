import { taxCategories, taxTreatments } from "@huygen/db";
import { isEuCountry } from "../tracking/vat-check";
import { dictionaries, fill } from "./dictionary";
import type { Language } from "./language";

export { taxCategories, taxTreatments };

export type TaxCategory = (typeof taxCategories)[number];

export type TaxTreatment = { kind: Exclude<(typeof taxTreatments)[number], "exempt"> } | { kind: "exempt"; reason: string };

export const standardTreatment: TaxTreatment = { kind: "standard" };

const categoryOfTreatment = { reverse_charge: "AE", outside_scope: "O", exempt: "E" } as const;

export function taxCategoryOf(treatment: TaxTreatment, vatRate: number): TaxCategory {
  if (treatment.kind !== "standard") return categoryOfTreatment[treatment.kind];
  return vatRate === 0 ? "Z" : "S";
}

const outsideScopeUnderFrenchLaw = "TVA non applicable, art. 259-1 du CGI";

export function taxMentionOf(treatment: TaxTreatment, language: Language, sellerCountry: string | null) {
  const words = dictionaries[language];
  switch (treatment.kind) {
    case "standard":
      return null;
    case "reverse_charge":
      return words.reverseCharge;
    case "outside_scope":
      return language === "fr" && sellerCountry === "FR" ? outsideScopeUnderFrenchLaw : words.outsideScope;
    case "exempt":
      return fill(words.exempt, { reason: treatment.reason });
  }
}

export function taxNameOn(workspace: { country: string | null; taxName: string }, language: Language) {
  return isEuCountry(workspace.country) ? dictionaries[language].taxWord : workspace.taxName;
}

const withoutTax = {
  reverse_charge: "under reverse charge",
  outside_scope: "outside the scope of EU VAT",
  exempt: "under the exemption",
} as const;

export function fixedRateProblemOf(treatment: TaxTreatment, vatRate: number | undefined) {
  if (treatment.kind === "standard" || vatRate === undefined || vatRate === 0) return undefined;
  return `Lines have no tax ${withoutTax[treatment.kind]}, so the rate cannot be changed.`;
}

export interface TaxSituation {
  workspaceCountry: string | null;
  clientCountry: string;
  hasVatNumber: boolean;
}

export function suggestedTaxTreatment({ workspaceCountry, clientCountry, hasVatNumber }: TaxSituation): TaxTreatment {
  if (!isEuCountry(workspaceCountry) || clientCountry === workspaceCountry) return standardTreatment;
  if (!isEuCountry(clientCountry)) return { kind: "outside_scope" };
  return hasVatNumber ? { kind: "reverse_charge" } : standardTreatment;
}
