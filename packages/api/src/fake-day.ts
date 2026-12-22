import { readAroundTheDays, type CalendarRange } from "@huygen/domain";

const day = 24 * 60 * 60 * 1000;

const halfDay = day / 2;

export function lastMidnightOf({ from, to }: CalendarRange) {
  const isReadAroundTheDays = Math.round((to.getTime() - from.getTime()) / halfDay) % 2 === 1;
  return to.getTime() - (isReadAroundTheDays ? readAroundTheDays : 0) - day;
}
