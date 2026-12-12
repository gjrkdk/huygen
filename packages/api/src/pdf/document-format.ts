import { locales, type Language } from "@huygen/domain";

const narrowSpaces = /\u202f/g;

function numbers(language: Language, options: Intl.NumberFormatOptions) {
  return (value: number) => new Intl.NumberFormat(locales[language], options).format(value).replace(narrowSpaces, " ");
}

export function formatMoney(language: Language, { amount, currency }: { amount: number; currency: string }) {
  return numbers(language, { style: "currency", currency })(amount / 100);
}

export function formatMinutes(minutes: number) {
  const sign = minutes < 0 ? "-" : "";
  const absolute = Math.abs(minutes);
  return `${sign}${Math.trunc(absolute / 60)}:${String(absolute % 60).padStart(2, "0")}`;
}

export function formatDecimal(language: Language, decimal: string) {
  const [whole = "", fraction] = decimal.split(".");
  const formatted = numbers(language, { maximumFractionDigits: 0 })(Number(whole));
  const separator = numbers(language, { minimumFractionDigits: 1 })(0.5).charAt(1);
  return fraction ? `${whole.startsWith("-") && Number(whole) === 0 ? "-" : ""}${formatted}${separator}${fraction}` : formatted;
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

export function formatIban(iban: string) {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}
