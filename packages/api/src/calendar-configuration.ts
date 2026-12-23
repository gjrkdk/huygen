import type { Calendar, CalendarRange, ReadCalendarLink } from "@huygen/domain";
import { lastMidnightOf } from "./fake-day";

const fakeFeed = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Huygen//Fake calendar link//EN",
  "X-WR-CALNAME:Work",
  "BEGIN:VEVENT",
  "UID:client-call",
  "SUMMARY:Client call",
  "DTSTART;TZID=Europe/Amsterdam:20260101T160000",
  "DTEND;TZID=Europe/Amsterdam:20260101T170000",
  "RRULE:FREQ=DAILY",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

type Environment = Readonly<Record<string, string | undefined>>;

const hour = 60 * 60 * 1000;

const day = 24 * hour;

const fakeEvents = [
  { name: "weekly", seriesId: "weekly", title: "Weekly", daysBefore: 1, startsAfterMidnight: 11 * hour, lasts: hour },
  { name: "standup", seriesId: null, title: "Standup", daysBefore: 0, startsAfterMidnight: 9 * hour, lasts: hour / 4 },
  { name: "weekly", seriesId: "weekly", title: "Weekly", daysBefore: 0, startsAfterMidnight: 11 * hour, lasts: hour },
  { name: "workshop", seriesId: null, title: "Acme workshop", daysBefore: 0, startsAfterMidnight: 14 * hour, lasts: 1.5 * hour },
];

function fakeEventsOn(range: CalendarRange) {
  const lastMidnight = lastMidnightOf(range);
  return fakeEvents.map(({ name, seriesId, title, daysBefore, startsAfterMidnight, lasts }) => {
    const midnight = lastMidnight - daysBefore * day;
    return {
      id: `${name}${new Date(midnight).toISOString().slice(0, 10).replaceAll("-", "")}`,
      calendar: "google" as const,
      calendarName: null,
      seriesId,
      title,
      allDay: false,
      startsAt: new Date(midnight + startsAfterMidnight),
      endsAt: new Date(midnight + startsAfterMidnight + lasts),
      declined: false,
      free: false,
    };
  });
}

export function calendarFrom(environment: Environment): Calendar | null {
  const calendar = environment.GOOGLE_CALENDAR?.trim();
  if (!calendar) return null;
  if (calendar !== "fake") {
    throw new Error(`GOOGLE_CALENDAR is "${calendar}"; leave it out to use Google, or set it to "fake" for development and tests.`);
  }
  return { eventsOf: async (_userId, range) => fakeEventsOn(range) };
}

export function calendarLinksFrom(environment: Environment): ReadCalendarLink | null {
  const links = environment.CALENDAR_LINKS?.trim();
  if (!links) return null;
  if (links !== "fake") {
    throw new Error(`CALENDAR_LINKS is "${links}"; leave it out to read calendar links, or set it to "fake" for development and tests.`);
  }
  const stopped = new Set<string>();
  return async (address) => {
    if (stopped.has(address)) return { outcome: "stopped_working" };
    if (address.includes("stops-working")) stopped.add(address);
    return { outcome: "calendar", text: fakeFeed };
  };
}
