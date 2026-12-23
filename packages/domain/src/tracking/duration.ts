const hoursAndMinutes = /^(-?)(\d+):([0-5]\d)$/;
const decimalHours = /^(-?)(\d+)(?:[.,](\d{1,4}))?$/;
export const minutesInADay = 24 * 60;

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

const withinADayLimit = { atMost: minutesInADay, tooLong: "A duration cannot be longer than 24 hours." };

export function readDuration(
  text: string,
  limit = withinADayLimit,
): { minutes: number; problem?: undefined } | { minutes?: undefined; problem: string } {
  const duration = signedMinutes(text.trim());
  if (!duration) return { problem: "Enter a duration such as 1:30 or 1.5." };
  if (duration.negative || duration.minutes === 0) return { problem: "A duration must be more than zero." };
  if (duration.minutes > limit.atMost) return { problem: limit.tooLong };
  return { minutes: duration.minutes };
}

function roundedHalfUp(value: number) {
  return Math.floor(value + 0.5);
}

export function withinADay(minutes: number) {
  return Math.min(minutes, minutesInADay);
}

export function elapsedMinutes(startsAt: Date, endsAt: Date) {
  const minutes = roundedHalfUp((endsAt.getTime() - startsAt.getTime()) / 60_000);
  return withinADay(Math.max(minutes, 1));
}

export function wholeMinuteOf(moment: Date) {
  return new Date(Math.floor(moment.getTime() / 60_000) * 60_000);
}

const fiveMinutes = 5 * 60_000;

export function roundedDownToFiveMinutes(milliseconds: number) {
  return Math.floor(milliseconds / fiveMinutes) * fiveMinutes;
}

export function roundedUpToFiveMinutes(milliseconds: number) {
  return Math.ceil(milliseconds / fiveMinutes) * fiveMinutes;
}

const timeOfDay = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function minutesSinceMidnight(text: string | undefined) {
  const time = timeOfDay.exec(text?.trim() ?? "");
  return time ? Number(time[1]) * 60 + Number(time[2]) : undefined;
}

export type PlacedInTime = (minutesSinceMidnight: number) => number;

const onTheDayItself: PlacedInTime = (minutes) => minutes;

const startAndEndExample = "Enter a start and an end such as 09:00 and 10:30.";

export function readStartAndEnd(
  start: string | undefined,
  end: string | undefined,
  placed = onTheDayItself,
): { minutes: number; from: number; to: number; problems?: undefined } | { minutes?: undefined; from?: undefined; to?: undefined; problems: { start?: string | undefined; end?: string | undefined } } {
  const startTime = minutesSinceMidnight(start);
  const endTime = minutesSinceMidnight(end);
  if (startTime === undefined || endTime === undefined) {
    return {
      problems: {
        start: startTime === undefined ? startAndEndExample : undefined,
        end: endTime === undefined ? startAndEndExample : undefined,
      },
    };
  }
  const from = placed(startTime);
  const to = placed(endTime);
  if (to <= from) return { problems: { end: "The end must be later than the start." } };
  return { minutes: to - from, from, to };
}
