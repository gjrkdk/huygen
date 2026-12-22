import { readAroundTheDays, suggestedDaysBefore, type CalendarRange } from "@huygen/domain";

const day = 24 * 60 * 60 * 1000;

export function lastMidnightOf({ from, to }: CalendarRange) {
  const beyondTheDays = to.getTime() - from.getTime() - (suggestedDaysBefore + 1) * day;
  const readAround = Math.round(beyondTheDays / (2 * readAroundTheDays)) * readAroundTheDays;
  return to.getTime() - readAround - day;
}
