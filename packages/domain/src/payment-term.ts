export const paymentTermProblem = "Enter a payment term in whole days, from 0 to 365.";

export function isPaymentTerm(days: number) {
  return Number.isInteger(days) && days >= 0 && days <= 365;
}
