import { isTimeZone, momentAt, type CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";

type ZonedClock = (wall: ICAL.Time) => Date;

export interface FeedTime {
  wall: ICAL.Time;
  clock: ZonedClock;
}

export const widestZoneDifference = 2 * 86_400_000;
const partsOfAPlainChange = new Set(["BYMONTH", "BYDAY", "BYMONTHDAY"]);

function withoutZone(time: ICAL.Time) {
  const wall = time.clone();
  wall.zone = ICAL.Timezone.localTimezone;
  return wall;
}

const utcClock: ZonedClock = (wall) => new Date(wall.toUnixTime() * 1000);

function namedClock(timeZone: string): ZonedClock {
  return (wall) => {
    const date = utcClock(wall).toISOString().slice(0, 10);
    return new Date(momentAt(date, wall.hour * 60 + wall.minute, timeZone).getTime() + wall.second * 1000);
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

function changesPlainly(definition: ICAL.Component) {
  const changes = definition.getAllSubcomponents();
  const rules = changes.flatMap((change) => change.getAllProperties("rrule").map((property) => property.getFirstValue() as ICAL.Recur));
  return (
    changes.length > 0 &&
    rules.every(({ freq, parts }) => freq === "YEARLY" && parts.BYMONTH?.length === 1 && Object.keys(parts).every((part) => partsOfAPlainChange.has(part)))
  );
}

function clocksOf(calendar: ICAL.Component) {
  const definitions = new Map(calendar.getAllSubcomponents("vtimezone").map((zone) => [String(zone.getFirstPropertyValue("tzid")), zone]));
  const clocks = new Map<string, ZonedClock | null>();

  function clockFor(name: string): ZonedClock | null {
    const definition = definitions.get(name);
    if (definition && changesPlainly(definition)) return definedClock(definition);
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
      property.getValues().map((value: ICAL.Time | ICAL.Period) => {
        const time = value instanceof ICAL.Period ? value.start : value;
        return { wall: withoutZone(time), clock: time.zone === ICAL.Timezone.utcTimezone ? utcClock : clockOf(property) };
      }),
    );
}

export function dateOf({ wall }: FeedTime) {
  return utcClock(wall).toISOString().slice(0, 10);
}

export function momentOf({ wall, clock }: FeedTime) {
  return wall.isDate ? utcClock(wall) : clock(wall);
}

export function isFarOutside(start: FeedTime, end: FeedTime, { from, to }: CalendarRange) {
  return utcClock(start.wall).getTime() > to.getTime() + widestZoneDifference || utcClock(end.wall).getTime() < from.getTime() - widestZoneDifference;
}

export function keyOf(time: FeedTime) {
  return time.wall.isDate ? dateOf(time) : momentOf(time).toISOString();
}

export function later({ wall, clock }: FeedTime, duration: ICAL.Duration): FeedTime {
  const moved = wall.clone();
  moved.addDuration(duration);
  return { wall: moved, clock };
}

export function untilOf({ until }: ICAL.Recur, { clock }: FeedTime): FeedTime | null {
  if (!until) return null;
  return { wall: withoutZone(until), clock: until.zone === ICAL.Timezone.utcTimezone ? utcClock : clock };
}
