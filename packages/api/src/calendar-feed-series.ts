import type { CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";
import { dateOf, momentOf, secondsPerDay, untilOf, widestZoneDifferenceInMilliseconds, type FeedTime } from "./calendar-feed-times";
import { unlessUnreadable } from "./calendar-feed-unreadable";

const mostStepsPerRule = 10_000;
const longestRuleMilliseconds = 1000;
const yearsBeforeTheCalendarRepeats = 400;
const partsNamingDays = ["BYDAY", "BYMONTHDAY", "BYYEARDAY", "BYWEEKNO"];

const shortestSecondsPerPeriod: Record<string, number> = {
  SECONDLY: 1,
  MINUTELY: 60,
  HOURLY: 3600,
  DAILY: secondsPerDay,
  WEEKLY: 7 * secondsPerDay,
  MONTHLY: 28 * secondsPerDay,
  YEARLY: 365 * secondsPerDay,
};

type DayTest = (day: ICAL.Time) => boolean;

class BoundedIterator extends ICAL.RecurIterator {
  private steps = 0;
  private readonly deadline = performance.now() + longestRuleMilliseconds;

  constructor(
    options: { rule: ICAL.Recur; dtstart: ICAL.Time },
    private readonly isDayOfTheRule: DayTest,
    private readonly keepGoing: () => void,
  ) {
    super(options);
  }

  override check_contracting_rules() {
    this.keepGoing();
    this.steps += 1;
    if (this.steps > mostStepsPerRule || performance.now() > this.deadline) throw new Error("This rule takes too long.");
    if (this.last.compare(this.lastDay) > 0) throw new Error("This rule has passed the last day.");
    return super.check_contracting_rules() && this.isDayOfTheRule(this.last);
  }

  override increment_month() {
    super.increment_month();
    if (this.last.year > this.lastDay.year + yearsBeforeTheCalendarRepeats) throw new Error("This rule names a day that never comes.");
  }

  private get lastDay() {
    return this.rule.until!;
  }
}

function dayTestOf({ freq, interval, parts }: ICAL.Recur, start: ICAL.Time): DayTest {
  const isNamed = (values: (string | number)[] | undefined, ...candidates: number[]) => !values || values.some((value) => candidates.includes(Number(value)));
  return ({ year, month, day }) =>
    (freq !== "YEARLY" || (year - start.year) % interval === 0) &&
    isNamed(parts.BYMONTH, month) &&
    isNamed(parts.BYMONTHDAY, day, day - ICAL.Time.daysInMonth(month, year) - 1);
}

function withDayOfTheStart(rule: ICAL.Recur, start: ICAL.Time): ICAL.Recur {
  if (partsNamingDays.some((part) => part in rule.parts)) return rule;
  const day = { MONTHLY: { BYMONTHDAY: [start.day] }, YEARLY: { BYMONTH: [start.month], BYMONTHDAY: [start.day] } }[rule.freq as string];
  return Object.assign(rule.clone(), { parts: { ...day, ...rule.parts } });
}

function widerStepsOf(rule: ICAL.Recur, lastDay: ICAL.Time): ICAL.Recur {
  const days = rule.parts.BYMONTHDAY;
  const others = Object.fromEntries(Object.entries(rule.parts).filter(([part]) => part !== "BYMONTH" && part !== "BYMONTHDAY"));
  const steps = Object.assign(rule.clone(), { until: lastDay });
  if (rule.freq === "YEARLY") {
    const namesDaysOfMonthsOnly = days && Object.keys(others).length === 0;
    return namesDaysOfMonthsOnly ? Object.assign(steps, { freq: "MONTHLY" as const, interval: 1, parts: { BYMONTHDAY: days } }) : steps;
  }
  return Object.assign(steps, { parts: rule.freq === "MONTHLY" && days ? { ...others, BYMONTHDAY: days } : others });
}

function withIntervalUpTo(lastDay: ICAL.Time, rule: ICAL.Recur, start: ICAL.Time): ICAL.Recur {
  const periodsLeft = (lastDay.toUnixTime() - start.toUnixTime()) / shortestSecondsPerPeriod[rule.freq]!;
  const firstIntervalPastTheLastDay = Math.max(1, Math.ceil(periodsLeft) + 1);
  return Object.assign(rule.clone(), { interval: Math.min(rule.interval, firstIntervalPastTheLastDay) });
}

function startNear(moment: Date, rule: ICAL.Recur, start: ICAL.Time) {
  if (rule.count) return start;
  if (rule.freq === "YEARLY") return start;
  return rule.freq === "MONTHLY" ? monthNear(moment, rule, start) : periodNear(moment, rule, start);
}

function periodNear(moment: Date, { freq, interval }: ICAL.Recur, start: ICAL.Time) {
  const step = shortestSecondsPerPeriod[freq]! * interval;
  const ahead = moment.getTime() / 1000 - start.toUnixTime();
  if (ahead < step) return start;
  const seconds = Math.floor(ahead / step) * step;
  const near = start.clone();
  near.adjust(Math.floor(seconds / secondsPerDay), 0, 0, seconds % secondsPerDay);
  return near;
}

function monthNear(moment: Date, { interval }: ICAL.Recur, start: ICAL.Time) {
  const ahead = (moment.getUTCFullYear() - start.year) * 12 + moment.getUTCMonth() + 1 - start.month;
  if (ahead < interval) return start;
  const month = start.month - 1 + Math.floor(ahead / interval) * interval;
  return new ICAL.Time({ ...start.toJSON(), year: start.year + Math.floor(month / 12), month: (month % 12) + 1, day: 1 }, ICAL.Timezone.localTimezone);
}

function isAfter(time: FeedTime, until: FeedTime) {
  return until.wall.isDate ? dateOf(time) > dateOf(until) : momentOf(time) > momentOf(until);
}

export function* occurrencesOfRule(rule: ICAL.Recur, start: FeedTime, { from, to }: CalendarRange, keepGoing: () => void): Generator<FeedTime> {
  const until = untilOf(rule, start);
  const earliest = new Date(from.getTime() - widestZoneDifferenceInMilliseconds);
  const wholeRule = withDayOfTheStart(rule, start.wall);
  const isDayOfTheRule = dayTestOf(wholeRule, start.wall);
  const lastDay = ICAL.Time.fromJSDate(new Date(to.getTime() + widestZoneDifferenceInMilliseconds), true);
  const steps = withIntervalUpTo(lastDay, widerStepsOf(wholeRule, lastDay), start.wall);
  const iterator = unlessUnreadable(() => new BoundedIterator({ rule: steps, dtstart: startNear(earliest, steps, start.wall) }, isDayOfTheRule, keepGoing), null);
  const nextWall = () => unlessUnreadable(() => iterator?.next(), null);
  for (let wall = nextWall(); wall; wall = nextWall()) {
    if (!isDayOfTheRule(wall)) {
      if (steps.count) steps.count += 1;
      continue;
    }
    if (wall.toUnixTime() * 1000 < earliest.getTime()) continue;
    const occurrence = { wall: wall.clone(), clock: start.clock };
    if (momentOf(occurrence) >= to || (until && isAfter(occurrence, until))) return;
    yield occurrence;
  }
}
