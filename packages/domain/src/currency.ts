export const currencies = [
  "EUR",
  "AUD",
  "BRL",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "GBP",
  "HKD",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "ISK",
  "JPY",
  "KRW",
  "MXN",
  "MYR",
  "NOK",
  "NZD",
  "PHP",
  "PLN",
  "RON",
  "SEK",
  "SGD",
  "THB",
  "TRY",
  "USD",
  "ZAR",
] as const;

export type Currency = (typeof currencies)[number];

export const largestAmount = 2_147_483_647;

export const currencyProblem = "Choose EUR or a currency the European Central Bank publishes a reference rate for.";

const currenciesWithoutDecimals: readonly string[] = ["ISK", "JPY", "KRW"];

export function isCurrency(value: unknown): value is Currency {
  return currencies.includes(value as Currency);
}

export function decimalsOf(currency: string) {
  return currenciesWithoutDecimals.includes(currency) ? 0 : 2;
}

export function decimalOfMinorUnits(amount: number, currency: string) {
  const decimals = decimalsOf(currency);
  const sign = amount < 0 ? "-" : "";
  const digits = String(Math.abs(amount)).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  return decimals === 0 ? `${sign}${whole}` : `${sign}${whole}.${digits.slice(-decimals)}`;
}

const typedAmount = /^(-?)(\d+)(?:[.,](\d+))?$/;

export function minorUnitsFrom(input: string, currency: string) {
  const match = typedAmount.exec(input.trim());
  const decimals = decimalsOf(currency);
  if (!match) return undefined;
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > decimals) return undefined;
  const amount = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, "0") || "0");
  return sign ? -amount : amount;
}

function signOf(locale: string, currency: string, currencyDisplay: "symbol" | "narrowSymbol") {
  const parts = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay }).formatToParts(1);
  return parts.find(({ type }) => type === "currency")?.value;
}

const narrowSigns = currencies.map((currency) => signOf("en", currency, "narrowSymbol"));

const sharedSigns = new Set(narrowSigns.filter((sign, index) => narrowSigns.indexOf(sign) !== index));

function currencyDisplayIn(locale: string, currency: string) {
  return sharedSigns.has(signOf(locale, currency, "symbol")) ? "code" : "symbol";
}

export function formattedMoney(locale: string, { amount, currency }: { amount: number; currency: string }) {
  const decimals = decimalsOf(currency);
  const format = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: currencyDisplayIn(locale, currency),
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return format.format(amount / 10 ** decimals);
}

export function roundedHalfAwayFromZero(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n) return -roundedHalfAwayFromZero(-numerator, denominator);
  return Number((2n * numerator + denominator) / (2n * denominator));
}

export function sameNumberIn<Target extends string>(amount: number, from: string, to: Target) {
  const shift = decimalsOf(to) - decimalsOf(from);
  return {
    amount: shift >= 0 ? amount * 10 ** shift : roundedHalfAwayFromZero(BigInt(amount), 10n ** BigInt(-shift)),
    currency: to,
  };
}
