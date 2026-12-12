import { decimalOfMinorUnits, minorUnitsFrom } from "@huygen/api/format";

export function amountFrom(input: string, currency: string) {
  return minorUnitsFrom(input, currency);
}

export function amountInput({ amount, currency }: { amount: number; currency: string }) {
  return decimalOfMinorUnits(amount, currency);
}

export function invalidHourlyRate(currency: string) {
  return `Enter the hourly rate in ${currency}, such as ${decimalOfMinorUnits(9550, currency)}.`;
}

export function invalidUnitPrice(currency: string) {
  const example = decimalOfMinorUnits(4950, currency);
  const discount = decimalOfMinorUnits(-1000, currency);
  return `Enter the unit price in ${currency}, such as ${example}, or ${discount} for a discount.`;
}
