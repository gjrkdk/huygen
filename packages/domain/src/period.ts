import { isCalendarDate } from "./calendar-date";

const noFrom = "Enter the first day of the period, such as 2026-11-01.";
const noTo = "Enter the last day of the period, such as 2026-11-30.";
const reversed = "The last day of the period cannot be before the first.";

function dayProblem(day: string | undefined, required: boolean, problem: string) {
  if (day === undefined) return required ? problem : undefined;
  return isCalendarDate(day) ? undefined : problem;
}

export function periodProblems(from: string | undefined, to: string | undefined, { required }: { required: boolean }) {
  const fromProblem = dayProblem(from, required, noFrom);
  const toProblem = dayProblem(to, required, noTo);
  if (fromProblem || toProblem || from === undefined || to === undefined) return { from: fromProblem, to: toProblem };
  return { from: undefined, to: to < from ? reversed : undefined };
}
