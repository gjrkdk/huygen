export type DayItem<Entry, Suggestion> = { entry: Entry } | { suggestion: Suggestion };

function minuteOf(startsAt: string) {
  return Math.floor(Date.parse(startsAt) / 60_000);
}

export function dayItems<Entry extends { startsAt: string | null }, Suggestion extends { startsAt: string }>(
  entries: Entry[],
  suggestions: Suggestion[],
): DayItem<Entry, Suggestion>[] {
  if (suggestions.length === 0) return entries.map((entry) => ({ entry }));
  const timed = [
    ...entries.flatMap((entry) => (entry.startsAt === null ? [] : [{ startsAt: entry.startsAt, item: { entry } }])),
    ...suggestions.map((suggestion) => ({ startsAt: suggestion.startsAt, item: { suggestion } })),
  ].sort((one, other) => minuteOf(one.startsAt) - minuteOf(other.startsAt));
  const untimed = entries.filter((entry) => entry.startsAt === null).map((entry) => ({ entry }));
  return [...timed.map(({ item }) => item), ...untimed];
}
