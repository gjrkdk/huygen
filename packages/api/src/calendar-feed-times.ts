import { isTimeZone, momentAt, type CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";
import { hasUnreadableLine, unlessUnreadable } from "./calendar-feed-unreadable";

type ZonedClock = (wall: ICAL.Time) => Date;

export interface FeedTime {
  wall: ICAL.Time;
  clock: ZonedClock;
  ownEnd?: FeedTime;
}

export const secondsPerDay = 86_400;
export const widestZoneDifferenceInMilliseconds = 2 * secondsPerDay * 1000;
const longestEventInSeconds = 100 * 366 * secondsPerDay;
const partsNamingOneMoment = new Set(["BYMONTH", "BYSETPOS", "BYHOUR", "BYMINUTE", "BYSECOND"]);
const partsNamingDays = new Set(["BYDAY", "BYMONTHDAY"]);

function withoutZone(time: ICAL.Time) {
  const wall = time.clone();
  wall.zone = ICAL.Timezone.localTimezone;
  return wall;
}

const utcClock: ZonedClock = (wall) => new Date(wall.toUnixTime() * 1000);

function dateOfWall(wall: ICAL.Time) {
  return utcClock(wall).toISOString().slice(0, 10);
}

function feedTime(time: ICAL.Time, clock: ZonedClock): FeedTime {
  return { wall: withoutZone(time), clock: time.zone === ICAL.Timezone.utcTimezone ? utcClock : clock };
}

function valueTime(value: ICAL.Time | ICAL.Period, clock: ZonedClock): FeedTime {
  if (!(value instanceof ICAL.Period)) return feedTime(value, clock);
  const start = feedTime(value.start, clock);
  return { ...start, ownEnd: value.duration ? later(start, value.duration) : feedTime(value.getEnd(), clock) };
}

function namedClock(timeZone: string): ZonedClock {
  return (wall) => {
    return new Date(momentAt(dateOfWall(wall), wall.hour * 60 + wall.minute, timeZone).getTime() + wall.second * 1000);
  };
}

function definedClock(definition: ICAL.Component): ZonedClock {
  const zone = new ICAL.Timezone(definition);
  return (wall) => {
    const zoned = wall.clone();
    zoned.zone = zone;
    return new Date(zoned.toUnixTime() * 1000);
  };
}

function changesAtMostAFewTimesAYear(definition: ICAL.Component) {
  const changes = definition.getAllSubcomponents();
  const rules = changes.flatMap((change) => change.getAllProperties("rrule").map((property) => property.getFirstValue() as ICAL.Recur));
  return (
    changes.length > 0 &&
    rules.every(
      ({ freq, parts }) =>
        freq === "YEARLY" &&
        parts.BYMONTH !== undefined &&
        Object.entries(parts).every(([part, values]) => partsNamingDays.has(part) || (partsNamingOneMoment.has(part) && values?.length === 1)),
    )
  );
}

function isWhole(definition: ICAL.Component) {
  return ![definition, ...definition.getAllSubcomponents()].some(hasUnreadableLine);
}

function clocksOf(calendar: ICAL.Component) {
  const definitions = new Map(calendar.getAllSubcomponents("vtimezone").filter(isWhole).map((zone) => [String(zone.getFirstPropertyValue("tzid")), zone]));
  const clocks = new Map<string, ZonedClock | null>();

  function clockFor(name: string): ZonedClock | null {
    const definition = definitions.get(name);
    const defined = definition && unlessUnreadable(() => changesAtMostAFewTimesAYear(definition) && definedClock(definition), null);
    if (defined) return defined;
    return isTimeZone(name) ? namedClock(name) : null;
  }

  return (name: string) => {
    const known = clocks.get(name);
    if (known !== undefined) return known;
    const clock = clockFor(name);
    clocks.set(name, clock);
    return clock;
  };
}

export function feedTimes(calendar: ICAL.Component) {
  const clockNamed = clocksOf(calendar);
  const feedZone = calendar.getFirstPropertyValue("x-wr-timezone");
  const feedClock = (feedZone ? clockNamed(String(feedZone)) : null) ?? utcClock;

  function clockOf(property: ICAL.Property) {
    const zone = property.getFirstParameter("tzid");
    return (zone ? clockNamed(zone) : null) ?? feedClock;
  }

  return (event: ICAL.Component, name: string): FeedTime[] =>
    event.getAllProperties(name).flatMap((property) =>
      property.getValues().map((value: ICAL.Time | ICAL.Period) => valueTime(value, clockOf(property))),
    );
}

export function dateOf({ wall }: FeedTime) {
  return dateOfWall(wall);
}

export function momentOf({ wall, clock }: FeedTime) {
  return wall.isDate ? utcClock(wall) : clock(wall);
}

export function isFarOutside(start: FeedTime, end: FeedTime, { from, to }: CalendarRange) {
  return utcClock(start.wall).getTime() > to.getTime() + widestZoneDifferenceInMilliseconds || utcClock(end.wall).getTime() < from.getTime() - widestZoneDifferenceInMilliseconds;
}

export function keyOf(time: FeedTime) {
  return time.wall.isDate ? dateOf(time) : momentOf(time).toISOString();
}

export function later({ wall, clock }: FeedTime, duration: ICAL.Duration): FeedTime {
  if (Math.abs(duration.toSeconds()) > longestEventInSeconds) throw new Error("This event takes too long.");
  const moved = wall.clone();
  moved.addDuration(duration);
  return { wall: moved, clock };
}

export function untilOf({ until }: ICAL.Recur, { clock }: FeedTime): FeedTime | null {
  return until ? feedTime(until, clock) : null;
}
