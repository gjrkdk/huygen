const currenciesWithoutDecimals = new Set(["ISK", "JPY", "KRW"]);

export function minorUnitDigits(currency: string) {
  return currenciesWithoutDecimals.has(currency) ? 0 : 2;
}
