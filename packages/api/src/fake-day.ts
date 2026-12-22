import { readAroundTheDays, suggestedDaysBefore, type CalendarRange } from "@huygen/domain";

const hour = 60 * 60 * 1000;

const day = 24 * hour;

const clockChange = hour;

const numbersOfDaysAsked = [1, suggestedDaysBefore + 1];

export function lastMidnightOf({ from, to }: CalendarRange) {
  const length = to.getTime() - from.getTime();
  const isReadAroundTheDays = numbersOfDaysAsked.some((days) => {
    const lengthWhenReadAround = readAroundTheDays + days * day + readAroundTheDays;
    return Math.abs(length - lengthWhenReadAround) <= clockChange;
  });
  const endOfLastDay = isReadAroundTheDays ? to.getTime() - readAroundTheDays : to.getTime();
  return endOfLastDay - day;
}
