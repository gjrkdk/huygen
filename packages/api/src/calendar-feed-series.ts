import type { CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";
import { dateOf, momentOf, untilOf, widestZoneDifference, type FeedTime } from "./calendar-feed-times";
import { unlessUnreadable } from "./calendar-feed-unreadable";

const mostStepsPerRule = 10_000;
const secondsPerDay = 86_400;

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
  const step = (secondsPerPeriod[rule.freq] ?? 0) * rule.interval;
  const ahead = (moment.getTime() - widestZoneDifference) / 1000 - start.toUnixTime();
  if (rule.count || step === 0 || ahead < step) return start;
  const seconds = Math.floor(ahead / step) * step;
  const near = start.clone();
  near.adjust(Math.floor(seconds / secondsPerDay), 0, 0, seconds % secondsPerDay);
  return near;
}

function isAfter(time: FeedTime, until: FeedTime) {
  return until.wall.isDate ? dateOf(time) > dateOf(until) : momentOf(time) > momentOf(until);
}

export function* occurrencesOfRule(rule: ICAL.Recur, start: FeedTime, { from, to }: CalendarRange, keepGoing: () => void): Generator<FeedTime> {
  const until = untilOf(rule, start);
  const endless = Object.assign(rule.clone(), { until: null });
  const iterator = unlessUnreadable(() => new BoundedIterator({ rule: endless, dtstart: startNear(from, rule, start.wall) }, keepGoing), null);
  const nextWall = () => unlessUnreadable(() => iterator?.next(), null);
  for (let wall = nextWall(); wall; wall = nextWall()) {
    const occurrence = { wall: wall.clone(), clock: start.clock };
    if (momentOf(occurrence) >= to || (until && isAfter(occurrence, until))) return;
    yield occurrence;
  }
}
