import { defaultFreeAccessDays } from "@huygen/domain";

export function freeAccessDaysFrom(environment: Readonly<Record<string, string | undefined>>): number {
  const value = environment.FREE_ACCESS_DAYS?.trim();
  if (!value) return defaultFreeAccessDays;
  const days = Number(value);
  if (!Number.isInteger(days) || days < 0) {
    throw new Error(`FREE_ACCESS_DAYS is "${value}"; leave it out for ${defaultFreeAccessDays}, or set it to a whole number of 0 or more.`);
  }
  return days;
}
