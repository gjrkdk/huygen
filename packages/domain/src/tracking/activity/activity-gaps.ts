import { sharedDestinationOf, type Destination, type TimeSpan } from "../suggestion";

const minute = 60_000;
const shortestGap = 30 * minute;
const longestGap = 4 * 60 * minute;

export interface WorkItem extends TimeSpan {
  destination: Destination | null;
}

export interface Gap extends TimeSpan {
  destination: Destination;
}

function isAskedAbout({ startsAt, endsAt }: TimeSpan) {
  const length = endsAt.getTime() - startsAt.getTime();
  return length >= shortestGap && length <= longestGap;
}

function gapBefore(next: WorkItem, items: WorkItem[], dayOf: (moment: Date) => string): Gap[] {
  const earlier = items.filter(({ startsAt }) => startsAt < next.startsAt);
  const lastEnd = Math.max(...earlier.map(({ endsAt }) => endsAt.getTime()));
  const gap = { startsAt: new Date(lastEnd), endsAt: next.startsAt };
  if (!isAskedAbout(gap)) return [];
  const before = earlier.filter(({ endsAt }) => endsAt.getTime() === lastEnd);
  const after = items.filter(({ startsAt }) => startsAt.getTime() === next.startsAt.getTime());
  const destination = sharedDestinationOf([...before, ...after].map((item) => item.destination));
  const onOneDay = before.every(({ startsAt }) => dayOf(startsAt) === dayOf(next.startsAt));
  return destination && onOneDay ? [{ ...gap, destination }] : [];
}

function firstPerStart(items: WorkItem[]) {
  return [...new Map(items.map((item) => [item.startsAt.getTime(), item])).values()];
}

export function gapsBetween(items: WorkItem[], dayOf: (moment: Date) => string): Gap[] {
  return firstPerStart(items).flatMap((next) => gapBefore(next, items, dayOf));
}
