import { currencyProblem, isCurrency } from "../currency";
import type { Money } from "../tracking/project";

const quantityPattern = /^(\d{1,7})(?:\.(\d{1,3}))?$/;

const largestQuantity = 1_000_000_000;

export const quantityProblem = "Enter a quantity greater than 0 and at most 1000000, with at most three decimals.";

export function quantityToThousandths(quantity: string) {
  const match = quantityPattern.exec(quantity.trim());
  if (!match) return undefined;
  const [, whole, fraction = ""] = match;
  const thousandths = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return thousandths > 0 && thousandths <= largestQuantity ? thousandths : undefined;
}

export function quantityFromThousandths(thousandths: number) {
  const sign = thousandths < 0 ? "-" : "";
  const absolute = Math.abs(thousandths);
  const fraction = String(absolute % 1000).padStart(3, "0").replace(/0+$/, "");
  const whole = Math.trunc(absolute / 1000);
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

export function unitPriceProblem(unitPrice: Money) {
  if (!Number.isSafeInteger(unitPrice.amount)) return "A unit price is a whole number in the smallest unit of its currency, such as cents.";
  if (!isCurrency(unitPrice.currency)) return currencyProblem;
  return undefined;
}
