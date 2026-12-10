const vatRatePattern = /^(\d{1,3})(?:\.(\d{1,2}))?$/;

const maximumBasisPoints = 10_000;

export const vatRateProblem = "Enter a VAT rate from 0 to 100, with at most two decimals.";

export function vatRateToBasisPoints(percentage: string) {
  const match = vatRatePattern.exec(percentage.trim());
  if (!match) return undefined;
  const [, whole, fraction = ""] = match;
  const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return basisPoints <= maximumBasisPoints ? basisPoints : undefined;
}

export function vatRateFromBasisPoints(basisPoints: number) {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = String(basisPoints % 100).padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}
