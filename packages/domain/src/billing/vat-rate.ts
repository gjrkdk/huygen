const vatRatePattern = /^(\d{1,3})(?:\.(\d{1,2}))?$/;

export const maximumVatRateBasisPoints = 10_000;

export function isVatRate(percentage: string) {
  const basisPoints = toBasisPoints(percentage);
  return basisPoints !== undefined && basisPoints <= maximumVatRateBasisPoints;
}

export function vatRateToBasisPoints(percentage: string) {
  const basisPoints = toBasisPoints(percentage);
  if (basisPoints === undefined || basisPoints > maximumVatRateBasisPoints) {
    throw new RangeError(`"${percentage}" is not a VAT rate between 0 and 100.`);
  }
  return basisPoints;
}

export function vatRateFromBasisPoints(basisPoints: number) {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = String(basisPoints % 100).padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function toBasisPoints(percentage: string) {
  const match = vatRatePattern.exec(percentage);
  if (!match) return undefined;
  const [, whole, fraction = ""] = match;
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
