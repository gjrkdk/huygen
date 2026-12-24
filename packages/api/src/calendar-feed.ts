import { CalendarUnavailable, NotACalendar, type CalendarEvent, type CalendarFeed, type CalendarRange } from "@huygen/domain";
import ICAL from "ical.js";
import { occurrencesOfRule } from "./calendar-feed-series";
import { dateOf, feedTimes, isFarOutside, keyOf, later, momentOf, secondsPerDay, type FeedTime } from "./calendar-feed-times";
import { hasUnreadableLine, unlessUnreadable, unreadableLineMarker } from "./calendar-feed-unreadable";

ICAL.design.icalendar.property["x-wr-calname"] = { defaultType: "text" };

const longestReadingMilliseconds = 5000;
const longestLine = 64 * 1024;
const mostUnreadableLines = 10_000;
const longestUid = 500;
const componentEdge = /^(begin|end):\s*([\w.-]*\s*$|vcalendar|vevent|valarm|vtodo|vjournal|vfreebusy|vtimezone|standard|daylight|x-)/i;
const fold = /\r?\n[ \t]/g;

function linesWithinLimit(text: string) {
  return text
    .trimStart()
    .replace(fold, "")
    .replace(fold, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "" && line.length <= longestLine);
}

function isReadable(line: string) {
  return componentEdge.test(line) || unlessUnreadable(() => ICAL.parse.property(line) !== undefined, false);
}

function withUnreadableLinesMarked(lines: string[]) {
  let marked = 0;
  return lines.map((line) => {
    if (isReadable(line)) return line;
    if (++marked > mostUnreadableLines) throw new NotACalendar();
    return `${unreadableLineMarker}:`;
  });
}

function calendarOf(lines: string[]) {
  const calendar = unlessUnreadable(() => new ICAL.Component(ICAL.parse(lines.join("\n"))), null);
  return calendar?.name === "vcalendar" ? calendar : null;
}

function calendarIn(text: string) {
  const lines = linesWithinLimit(text);
  const calendar = calendarOf(lines) ?? calendarOf(withUnreadableLinesMarked(lines));
  if (!calendar) throw new NotACalendar();
  return calendar;
}

function textOf(component: ICAL.Component, property: string) {
  return String(component.getFirstPropertyValue(property) ?? "")
    .replaceAll("\0", "")
    .trim();
}

function hasUsableUid(entry: ICAL.Component) {
  const uid = textOf(entry, "uid");
  return uid !== "" && uid.length <= longestUid;
}

function apartFromTheCalendar(entry: ICAL.Component) {
  return new ICAL.Component(entry.toJSON());
}

function repeats(entry: ICAL.Component) {
  return entry.hasProperty("rrule") || entry.hasProperty("rdate");
}

function timeLimit() {
  const end = performance.now() + longestReadingMilliseconds;
  return () => {
    if (performance.now() > end) throw new CalendarUnavailable();
  };
}

function occurrencesNamedBy(property: string, entries: ICAL.Component[], timesOf: ReturnType<typeof feedTimes>) {
  const keys = new Map<string, Set<string>>();
  for (const entry of entries.filter((candidate) => candidate.hasProperty(property))) {
    const uid = textOf(entry, "uid");
    const known = keys.get(uid) ?? new Set();
    unlessUnreadable(() => timesOf(entry, property), []).forEach((time) => known.add(keyOf(time)));
    keys.set(uid, known);
  }
  return (uid: string, time: FeedTime) => {
    const known = keys.get(uid);
    return known !== undefined && (known.has(keyOf(time)) || known.has(dateOf(time)));
  };
}

function nameOf(calendar: ICAL.Component) {
  return textOf(calendar, "x-wr-calname") || null;
}

export function calendarNameIn(text: string) {
  return nameOf(calendarIn(text));
}

export function readCalendarFeed(text: string, range: CalendarRange): CalendarFeed {
  const keepGoing = timeLimit();
  const calendar = calendarIn(text);
  const timesOf = feedTimes(calendar);
  const entries = calendar
    .getAllSubcomponents("vevent")
    .map(apartFromTheCalendar)
    .filter(hasUsableUid);

  const isRemoved = occurrencesNamedBy("exdate", entries, timesOf);
  const isChanged = occurrencesNamedBy("recurrence-id", entries, timesOf);

  function endOf(entry: ICAL.Component, start: FeedTime) {
    const [end] = timesOf(entry, "dtend");
    if (end) return end;
    const duration = entry.getFirstPropertyValue("duration") as ICAL.Duration | null;
    if (duration) return later(start, duration);
    return start.wall.isDate ? later(start, ICAL.Duration.fromSeconds(secondsPerDay)) : start;
  }

  function* startsOf(entry: ICAL.Component, start: FeedTime, duration: number) {
    const reach = { from: new Date(range.from.getTime() - duration), to: range.to };
    yield start;
    yield* timesOf(entry, "rdate");
    for (const property of entry.getAllProperties("rrule")) {
      yield* occurrencesOfRule(property.getFirstValue() as ICAL.Recur, start, reach, keepGoing);
    }
  }

  function eventsOf(entry: ICAL.Component): CalendarEvent[] {
    keepGoing();
    if (hasUnreadableLine(entry)) return [];
    const uid = textOf(entry, "uid");
    const [start] = timesOf(entry, "dtstart");
    if (!start) return [];
    const end = endOf(entry, start);
    if (!repeats(entry) && isFarOutside(start, end, range)) return [];
    const duration = momentOf(end).getTime() - momentOf(start).getTime();
    if (duration <= 0 || textOf(entry, "status").toUpperCase() === "CANCELLED") return [];

    const eventAt = (time: FeedTime, original: FeedTime | null): CalendarEvent => ({
      id: original ? `${uid}_${keyOf(original)}` : uid,
      seriesId: original ? uid : null,
      title: textOf(entry, "summary"),
      allDay: time.wall.isDate,
      startsAt: momentOf(time),
      endsAt: time.ownEnd ? momentOf(time.ownEnd) : new Date(momentOf(time).getTime() + duration),
      declined: false,
      free: textOf(entry, "transp").toUpperCase() === "TRANSPARENT",
    });
    const takesTime = ({ startsAt, endsAt }: CalendarEvent) => startsAt < endsAt;
    const isInside = ({ startsAt, endsAt }: CalendarEvent) => startsAt < range.to && endsAt > range.from;

    const [original] = timesOf(entry, "recurrence-id");
    if (original) return isRemoved(uid, original) ? [] : [eventAt(start, original)].filter(isInside);
    if (!repeats(entry)) return [eventAt(start, null)].filter(isInside);

    const occurrences = new Map<string, CalendarEvent>();
    for (const time of startsOf(entry, start, duration)) {
      const event = eventAt(time, time);
      if (takesTime(event) && isInside(event) && !isRemoved(uid, time) && !isChanged(uid, time)) occurrences.set(event.id, event);
    }
    return [...occurrences.values()];
  }

  return { name: nameOf(calendar), events: entries.flatMap((entry) => unlessUnreadable(() => eventsOf(entry), [])) };
}
