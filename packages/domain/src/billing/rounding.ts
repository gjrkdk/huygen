import { invoiceRoundingDirections } from "@huygen/db";

const roundingSteps = [6, 15, 30] as const;

export interface InvoiceRounding {
  stepMinutes: (typeof roundingSteps)[number] | null;
  direction: (typeof invoiceRoundingDirections)[number];
}

export function isRoundingStep(minutes: number | null) {
  return minutes === null || roundingSteps.some((step) => step === minutes);
}

export function isRoundingDirection(direction: string) {
  return invoiceRoundingDirections.some((known) => known === direction);
}

export function roundedMinutes(minutes: number, { stepMinutes, direction }: InvoiceRounding) {
  if (stepMinutes === null) return minutes;
  const steps = direction === "up" ? Math.ceil(minutes / stepMinutes) : Math.floor((2 * minutes + stepMinutes) / (2 * stepMinutes));
  return steps * stepMinutes;
}
