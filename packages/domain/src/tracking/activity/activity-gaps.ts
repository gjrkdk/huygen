import { overlapsAny, sharedDestinationOf, type Destination, type TimedHour, type TimeSpan } from "../suggestion";
import { wholeMinuteOf } from "../duration";
import { leadIn } from "./activity-blocks";

const minute = 60_000;
const shortestGap = 30 * minute;
const longestGap = 4 * 60 * minute;

export interface WorkItem extends TimeSpan {
  workedFrom: Date;
  workedUntil: Date;
  hasLength: boolean;
  destination: Destination | null;
}

export interface Gap extends TimeSpan {
  destination: Destination;
}

function lengthOf({ startsAt, endsAt }: TimeSpan) {
  return endsAt.getTime() - startsAt.getTime();
}

function isAskedAbout(gap: TimeSpan) {
  const length = lengthOf(gap);
  return length >= shortestGap && length <= longestGap;
}

function latest(moments: Date[]) {
  return new Date(Math.max(...moments.map((moment) => moment.getTime())));
}

function earliest(moments: Date[]) {
  return new Date(Math.min(...moments.map((moment) => moment.getTime())));
}

function isSameMoment(one: Date, other: Date) {
  return one.getTime() === other.getTime();
}

function stretchBetween(hour: TimeSpan, moment: Date): TimeSpan {
  return hour.endsAt < moment ? { startsAt: hour.endsAt, endsAt: moment } : { startsAt: moment, endsAt: hour.startsAt };
}

export function isPartOfHourOn(projectId: string | undefined, moment: Date, hours: TimedHour[], work: TimeSpan[]) {
  return hours
    .filter(({ destination }) => destination.projectId === projectId)
    .map((hour) => stretchBetween(hour, moment))
    .some((stretch) => lengthOf(stretch) <= leadIn && !overlapsAny(stretch, work));
}

function inWholeMinutesAtMoments({ startsAt, endsAt }: TimeSpan, earlier: WorkItem[], later: WorkItem[]): TimeSpan {
  const endsOfBlocksAndHours = earlier.filter(({ hasLength }) => hasLength).map((item) => item.endsAt);
  const startsOfBlocksAndHours = later.filter(({ hasLength }) => hasLength).map((item) => item.startsAt);
  const isEndAtMoment = !startsOfBlocksAndHours.some((start) => isSameMoment(start, endsAt));
  return {
    startsAt: latest([wholeMinuteOf(startsAt), ...endsOfBlocksAndHours]),
    endsAt: isEndAtMoment ? wholeMinuteOf(endsAt) : endsAt,
  };
}

function gapUntil(endsAt: Date, items: WorkItem[], dayOf: (moment: Date) => string): Gap[] {
  const earlier = items.filter((item) => item.startsAt < endsAt);
  const later = items.filter((item) => item.startsAt >= endsAt);
  if (earlier.length === 0) return [];
  const gap = { startsAt: latest(earlier.map((item) => item.endsAt)), endsAt };
  const roundedGap = inWholeMinutesAtMoments(gap, earlier, later);
  if (!isAskedAbout(roundedGap)) return [];
  const lastWork = latest(earlier.map(({ workedUntil }) => workedUntil));
  const nextWork = earliest(later.map(({ workedFrom }) => workedFrom));
  const edges = [
    ...earlier.filter((item) => isSameMoment(item.endsAt, gap.startsAt) || isSameMoment(item.workedUntil, lastWork)),
    ...later.filter((item) => isSameMoment(item.startsAt, gap.endsAt) || isSameMoment(item.workedFrom, nextWork)),
  ];
  const destination = sharedDestinationOf(edges.map((item) => item.destination));
  const onOneDay = edges.every(({ startsAt }) => dayOf(startsAt) === dayOf(endsAt));
  return destination && onOneDay ? [{ ...roundedGap, destination }] : [];
}

export function gapsBetween(items: WorkItem[], dayOf: (moment: Date) => string): Gap[] {
  const starts = new Set(items.map(({ startsAt }) => startsAt.getTime()));
  return [...starts].flatMap((start) => gapUntil(new Date(start), items, dayOf));
}
