import { taxCategories, taxTreatments } from "@huygen/db";

export { taxCategories, taxTreatments };

export type TaxCategory = (typeof taxCategories)[number];

export type TaxTreatment = { kind: Exclude<(typeof taxTreatments)[number], "exempt"> } | { kind: "exempt"; reason: string };

export const standardTreatment: TaxTreatment = { kind: "standard" };

const categoryOfTreatment = { reverse_charge: "AE", outside_scope: "O", exempt: "E" } as const;

export function taxCategoryOf(treatment: TaxTreatment, vatRate: number): TaxCategory {
  if (treatment.kind !== "standard") return categoryOfTreatment[treatment.kind];
  return vatRate === 0 ? "Z" : "S";
}
