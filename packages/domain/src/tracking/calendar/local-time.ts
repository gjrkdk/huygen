const partsFormats = new Map<string, Intl.DateTimeFormat>();

function formatIn(timeZone: string) {
  const known = partsFormats.get(timeZone);
  if (known) return known;
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  partsFormats.set(timeZone, format);
  return format;
}

export function isTimeZone(text: string) {
  try {
    formatIn(text);
    return true;
  } catch {
    return false;
  }
}

function partsOf(moment: Date, timeZone: string) {
  const parts = Object.fromEntries(formatIn(timeZone).formatToParts(moment).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, second: parts.second! };
}

export function localDateOf(moment: Date, timeZone: string) {
  return partsOf(moment, timeZone).date;
}

export function localTimeOf(moment: Date, timeZone: string) {
  return partsOf(moment, timeZone).time;
}

function offsetAt(moment: Date, timeZone: string) {
  const { date, time, second } = partsOf(moment, timeZone);
  const wallClockAsUtc = Date.parse(`${date}T${time}:${second}Z`);
  const momentInWholeSeconds = Math.floor(moment.getTime() / 1000) * 1000;
  return wallClockAsUtc - momentInWholeSeconds;
}

export function startOfDayIn(date: string, timeZone: string) {
  const midnightInUtc = Date.parse(`${date}T00:00:00Z`);
  const firstGuess = midnightInUtc - offsetAt(new Date(midnightInUtc), timeZone);
  const secondGuess = midnightInUtc - offsetAt(new Date(firstGuess), timeZone);
  const thirdGuess = midnightInUtc - offsetAt(new Date(secondGuess), timeZone);
  const onTheDay = [firstGuess, secondGuess, thirdGuess].filter((guess) => localDateOf(new Date(guess), timeZone) === date);
  return new Date(Math.min(...onTheDay));
}

export function momentAt(date: string, minutesSinceMidnight: number, timeZone: string) {
  const wallClockAsUtc = Date.parse(`${date}T00:00:00Z`) + minutesSinceMidnight * 60_000;
  const firstGuess = wallClockAsUtc - offsetAt(new Date(wallClockAsUtc), timeZone);
  return new Date(wallClockAsUtc - offsetAt(new Date(firstGuess), timeZone));
}
