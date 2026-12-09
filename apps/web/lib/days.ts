export const notADayCount = "Enter the payment term as a number of days.";

export function daysFrom(text: string) {
  if (text === "") return null;
  return /^\d+$/.test(text) ? Number(text) : undefined;
}
