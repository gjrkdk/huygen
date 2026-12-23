import type { CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";
import { dateOf, momentOf, secondsPerDay, untilOf, widestZoneDifference, type FeedTime } from "./calendar-feed-times";
import { unlessUnreadable } from "./calendar-feed-unreadable";

const mostStepsPerRule = 10_000;

const secondsPerPeriod: Record<string, number> = {
  SECONDLY: 1,
  MINUTELY: 60,
  HOURLY: 3600,
  DAILY: secondsPerDay,
  WEEKLY: 7 * secondsPerDay,
};

class BoundedIterator extends ICAL.RecurIterator {
  private steps = 0;

  constructor(
    options: { rule: ICAL.Recur; dtstart: ICAL.Time },
    private readonly keepGoing: () => void,
  ) {
    super(options);
  }

  override check_contracting_rules() {
    this.keepGoing();
    this.steps += 1;
    if (this.steps > mostStepsPerRule) throw new Error("This rule takes too many steps.");
    return super.check_contracting_rules();
  }
}

function startNear(moment: Date, rule: ICAL.Recur, start: ICAL.Time) {
  if (rule.count) return start;
  return rule.freq === "MONTHLY" ? monthNear(moment, rule, start) : periodNear(moment, rule, start);
}

function periodNear(moment: Date, { freq, interval }: ICAL.Recur, start: ICAL.Time) {
  const step = (secondsPerPeriod[freq] ?? 0) * interval;
  const ahead = moment.getTime() / 1000 - start.toUnixTime();
  if (step === 0 || ahead < step) return start;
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

function endlessWithItsDay(rule: ICAL.Recur, start: ICAL.Time) {
  const namesItsDays = rule.freq !== "MONTHLY" || rule.parts.BYDAY || rule.parts.BYMONTHDAY;
  return Object.assign(rule.clone(), { until: null, parts: namesItsDays ? rule.parts : { ...rule.parts, BYMONTHDAY: [start.day] } });
}

function isAfter(time: FeedTime, until: FeedTime) {
  return until.wall.isDate ? dateOf(time) > dateOf(until) : momentOf(time) > momentOf(until);
}

export function* occurrencesOfRule(rule: ICAL.Recur, start: FeedTime, { from, to }: CalendarRange, keepGoing: () => void): Generator<FeedTime> {
  const until = untilOf(rule, start);
  const earliest = new Date(from.getTime() - widestZoneDifference);
  const options = { rule: endlessWithItsDay(rule, start.wall), dtstart: startNear(earliest, rule, start.wall) };
  const iterator = unlessUnreadable(() => new BoundedIterator(options, keepGoing), null);
  const nextWall = () => unlessUnreadable(() => iterator?.next(), null);
  for (let wall = nextWall(); wall; wall = nextWall()) {
    if (wall.toUnixTime() * 1000 < earliest.getTime()) continue;
    const occurrence = { wall: wall.clone(), clock: start.clock };
    if (momentOf(occurrence) >= to || (until && isAfter(occurrence, until))) return;
    yield occurrence;
  }
}
