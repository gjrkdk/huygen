import { isCalendarDate } from "../../../calendar-date";

export function readDuration(text: string): number | null {
  const value = text.trim();
  const decimal = /^(\d+)(?:[.,](\d+))?$/.exec(value);
  if (decimal) return Math.round(Number(`${decimal[1]}.${decimal[2] ?? "0"}`) * 60);
  const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  if (!clock) return null;
  return Number(clock[1]) * 60 + Number(clock[2]) + Math.round(Number(clock[3] ?? "0") / 60);
}

export const dateOrders = ["year_month_day", "day_month_year", "month_day_year"] as const;

export type DateOrder = (typeof dateOrders)[number];

const yearFirst = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/;
const yearLast = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[ T].*)?$/;

function calendarDate(year: string, month: string, day: string) {
  const date = `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isCalendarDate(date) ? date : null;
}

export function readDate(text: string, order: DateOrder): string | null {
  const value = text.trim();
  if (order === "year_month_day") {
    const parts = yearFirst.exec(value);
    return parts ? calendarDate(parts[1]!, parts[2]!, parts[3]!) : null;
  }
  const parts = yearLast.exec(value);
  if (!parts) return null;
  const [, first, second, year] = parts as unknown as [string, string, string, string];
  return order === "day_month_year" ? calendarDate(year, second, first) : calendarDate(year, first, second);
}

export function dateOrdersOf(text: string): DateOrder[] {
  return dateOrders.filter((order) => readDate(text, order) !== null);
}

const clockTime = /(?:^|[\sT])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?\s*(?:Z|[+-]\d{2}:?\d{2})?$/;

export function readTime(text: string): number | null {
  const parts = clockTime.exec(text.trim());
  if (!parts) return null;
  const [, hours, minutes, seconds, meridiem] = parts as unknown as [string, string, string, string | undefined, string | undefined];
  const hour = Number(hours);
  if (Number(minutes) > 59 || Number(seconds ?? "0") > 59) return null;
  if (meridiem && (hour < 1 || hour > 12)) return null;
  if (!meridiem && hour > 23) return null;
  const dayHour = meridiem ? (hour % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0) : hour;
  return dayHour * 60 + Number(minutes);
}

const yes = ["yes", "y", "true", "1", "x", "billable", "ja", "billed", "invoiced", "exported"];
const no = ["no", "n", "false", "0", "non-billable", "nee", "unbilled", "not invoiced", "open"];

export function readYesOrNo(text: string): boolean | null {
  const value = text.trim().toLowerCase();
  if (yes.includes(value)) return true;
  if (no.includes(value)) return false;
  return null;
}
