import { invoiceRoundingDirections, invoiceRoundingSteps } from "@huygen/db";

export { invoiceRoundingDirections, invoiceRoundingSteps };

export interface InvoiceRounding {
  stepMinutes: (typeof invoiceRoundingSteps)[number] | null;
  direction: (typeof invoiceRoundingDirections)[number];
}

export function isRoundingStep(minutes: number | null): minutes is InvoiceRounding["stepMinutes"] {
  return minutes === null || invoiceRoundingSteps.some((step) => step === minutes);
}

export function isRoundingDirection(direction: string): direction is InvoiceRounding["direction"] {
  return invoiceRoundingDirections.some((known) => known === direction);
}

export function roundedMinutes(minutes: number, { stepMinutes, direction }: InvoiceRounding) {
  if (stepMinutes === null) return minutes;
  const steps = direction === "up" ? Math.ceil(minutes / stepMinutes) : Math.floor((2 * minutes + stepMinutes) / (2 * stepMinutes));
  return steps * stepMinutes;
}
