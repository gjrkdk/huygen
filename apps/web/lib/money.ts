import { decimalOfMinorUnits } from "@huygen/api/format";

export function invalidHourlyRate(currency: string) {
  return `Enter the hourly rate in ${currency}, such as ${decimalOfMinorUnits(9550, currency)}.`;
}

export function invalidUnitPrice(currency: string) {
  const example = decimalOfMinorUnits(4950, currency);
  const discount = decimalOfMinorUnits(-1000, currency);
  return `Enter the unit price in ${currency}, such as ${example}, or ${discount} for a discount.`;
}
