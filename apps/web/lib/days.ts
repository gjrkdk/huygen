export const notADayCount = "Enter a payment term in whole days, from 0 to 365.";

export function daysFrom(text: string) {
  if (text === "") return null;
  return /^\d+$/.test(text) ? Number(text) : undefined;
}
