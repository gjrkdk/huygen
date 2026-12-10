import type { taxCategories } from "@huygen/db";

export type TaxCategory = (typeof taxCategories)[number];

export type TaxTreatment = { kind: "standard" | "reverse_charge" | "outside_scope" } | { kind: "exempt"; reason: string };

export const standardTreatment: TaxTreatment = { kind: "standard" };

const categoryOfTreatment = { reverse_charge: "AE", outside_scope: "O", exempt: "E" } as const;

export function taxCategoryOf(treatment: TaxTreatment, vatRate: number): TaxCategory {
  if (treatment.kind !== "standard") return categoryOfTreatment[treatment.kind];
  return vatRate === 0 ? "Z" : "S";
}
