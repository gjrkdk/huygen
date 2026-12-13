import { formattedMoney, locales, ratesPerEuroOf, type ExchangeRate, type Language } from "@huygen/domain";
import { formatMinutes, formatRatesPerEuro } from "../format";

export { formatIban, formatMinutes } from "../format";

const narrowSpaces = /\u202f/g;

function numbers(language: Language, options: Intl.NumberFormatOptions) {
  return (value: number) => new Intl.NumberFormat(locales[language], options).format(value).replace(narrowSpaces, " ");
}

export function formatMoney(language: Language, money: { amount: number; currency: string }) {
  return formattedMoney(locales[language], money).replace(narrowSpaces, " ");
}

export function formatDecimal(language: Language, decimal: string) {
  const separator = numbers(language, { minimumFractionDigits: 1 })(0.5).charAt(1);
  return decimal.replace(".", separator);
}

export function formatRateStatement(language: Language, rate: ExchangeRate) {
  return formatRatesPerEuro(ratesPerEuroOf(rate), (decimal) => formatDecimal(language, decimal));
}

type FormattedLine =
  | { kind: "time"; minutes: number; rate: { amount: number; currency: string } }
  | { kind: "manual"; quantity: string; unitPrice: { amount: number; currency: string } };

export function formatLineQuantity(language: Language, hoursUnit: string, line: FormattedLine) {
  return line.kind === "time" ? `${formatMinutes(line.minutes)} ${hoursUnit}` : formatDecimal(language, line.quantity);
}

export function formatLinePrice(language: Language, line: FormattedLine) {
  return formatMoney(language, line.kind === "time" ? line.rate : line.unitPrice);
}

export function formatDate(language: Language, date: string | Date) {
  const format = new Intl.DateTimeFormat(locales[language], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return format.format(typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date);
}

export function formatCountry(language: Language, code: string) {
  return new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code;
}
