import { InvalidTimeEntry } from "./invalid-time-entry";

const hoursAndMinutes = /^(-?)(\d+):([0-5]\d)$/;
const decimalHours = /^(-?)(\d+)(?:[.,](\d{1,4}))?$/;
const minutesInADay = 24 * 60;

function signedMinutes(text: string) {
  const clock = hoursAndMinutes.exec(text);
  if (clock) {
    const [, sign, hours, minutes] = clock;
    return { negative: sign === "-", minutes: Number(hours) * 60 + Number(minutes) };
  }
  const decimal = decimalHours.exec(text);
  if (decimal) {
    const [, sign, hours, fraction = ""] = decimal;
    const fractionMinutes = Math.round((Number(fraction || "0") * 60) / 10 ** fraction.length);
    return { negative: sign === "-", minutes: Number(hours) * 60 + fractionMinutes };
  }
  return undefined;
}

export function minutesFromDuration(text: string) {
  const duration = signedMinutes(text.trim());
  if (!duration) throw new InvalidTimeEntry("Enter a duration such as 1:30 or 1.5.");
  if (duration.negative || duration.minutes === 0) throw new InvalidTimeEntry("A duration must be more than zero.");
  if (duration.minutes > minutesInADay) throw new InvalidTimeEntry("A duration cannot be longer than 24 hours.");
  return duration.minutes;
}
