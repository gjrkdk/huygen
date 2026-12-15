import { isCalendarDate } from "./calendar-date";

const noFrom = "Enter the first day of the period, such as 2026-11-01.";
const noTo = "Enter the last day of the period, such as 2026-11-30.";

export function periodProblems(from: string | undefined, to: string | undefined, { required }: { required: boolean }) {
  const fromProblem = from === undefined ? (required ? noFrom : undefined) : isCalendarDate(from) ? undefined : noFrom;
  const toProblem = to === undefined ? (required ? noTo : undefined) : isCalendarDate(to) ? undefined : noTo;
  const reversed = !fromProblem && !toProblem && from !== undefined && to !== undefined && to < from;
  return { from: fromProblem, to: toProblem ?? (reversed ? "The last day of the period cannot be before the first." : undefined) };
}
