import { currencies, decimalOfMinorUnits, decimalsOf, formattedMoney, minorUnitsFrom, type Currency } from "@huygen/domain/currency";
import { locales } from "@huygen/domain/locales";
import type { TimeEntrySource } from "@huygen/domain";

export { currencies, decimalOfMinorUnits, decimalsOf, minorUnitsFrom, type Currency };

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

export function formatMoney(money: { amount: number; currency: string }) {
  return formattedMoney(locales.en, money);
}

export function formatMoneyIn(language: keyof typeof locales, money: { amount: number; currency: string }) {
  return formattedMoney(locales[language], money);
}

export function formatMinutes(minutes: number) {
  const sign = minutes < 0 ? "-" : "";
  const absolute = Math.abs(minutes);
  return `${sign}${Math.trunc(absolute / 60)}:${String(absolute % 60).padStart(2, "0")}`;
}

type FormattedLine =
  | { kind: "time"; minutes: number; rate: { amount: number; currency: string } }
  | { kind: "manual"; quantity: string; unitPrice: { amount: number; currency: string } };

export function formatHours(minutes: number) {
  return `${formatMinutes(minutes)} h`;
}

export function formatLineQuantity(line: FormattedLine) {
  return line.kind === "time" ? formatHours(line.minutes) : line.quantity;
}

export function formatLinePrice(line: FormattedLine) {
  return formatMoney(line.kind === "time" ? line.rate : line.unitPrice);
}

export function formatDate(date: string | Date) {
  return dateFormat.format(typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date);
}

export function formatTimeInUtc(moment: Date) {
  return `${timeFormat.format(moment)} UTC`;
}

export function formatPeriod({ from, to }: { from: string; to: string }) {
  return `${formatDate(from)} to ${formatDate(to)}`;
}

export function formatCountry(code: string) {
  return countryNames.of(code) ?? code;
}

const withDecimalPoint = (decimal: string) => decimal;

export function formatRatesPerEuro(rates: { currency: string; perEuro: string }[], decimal = withDecimalPoint) {
  return ["1 EUR", ...rates.map(({ currency, perEuro }) => `${decimal(perEuro)} ${currency}`)].join(" = ");
}

export function formatIban(iban: string) {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}

export function formatDays(days: number) {
  return days === 1 ? "1 day" : `${days} days`;
}

const taxTreatmentNames = {
  standard: "Standard",
  reverse_charge: "Reverse charge",
  outside_scope: "Outside the scope of EU VAT",
  exempt: "Exempt",
} as const;

export function formatTaxTreatment({ kind }: { kind: keyof typeof taxTreatmentNames }) {
  return taxTreatmentNames[kind];
}

export const languageNames = { en: "English", nl: "Dutch", de: "German", fr: "French" } as const;

export type LanguageCode = keyof typeof languageNames;

export const languageCodes = Object.keys(languageNames) as LanguageCode[];

export function formatLanguage(language: LanguageCode) {
  return languageNames[language];
}

export function languageCodeFrom(value: string) {
  return languageCodes.find((language) => language === value);
}

export function currencyFrom(value: string) {
  return currencies.find((currency) => currency === value);
}

export function formatInvoicedElsewhere({ tool, number }: { tool: string; number: string | null }) {
  return number === null ? `Invoiced in ${tool}` : `Invoiced in ${tool} #${number}`;
}

export function formatTimeEntrySource({ source, sourceApp }: { source: TimeEntrySource; sourceApp: string | null }) {
  if (source === "mcp") return `via ${sourceApp} (MCP)`;
  if (source === "api") return "via API";
  if (source === "import") return `Imported from ${sourceApp}`;
  if (source === "calendar") return "From the calendar";
  if (source === "activity") return "From activity";
  if (source === "agent") return "From an agent session";
  return null;
}
