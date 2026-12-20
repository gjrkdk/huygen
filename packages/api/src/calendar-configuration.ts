import type { Calendar, CalendarRange } from "@huygen/domain";

type Environment = Readonly<Record<string, string | undefined>>;

const hour = 60 * 60 * 1000;

const fakeDay = [
  { name: "standup", title: "Standup", startsAfterMidnight: 9 * hour, lasts: hour / 4 },
  { name: "workshop", title: "Acme workshop", startsAfterMidnight: 14 * hour, lasts: 1.5 * hour },
];

function fakeEventsOn({ to }: CalendarRange) {
  const midnight = to.getTime() - 24 * hour;
  return fakeDay.map(({ name, title, startsAfterMidnight, lasts }) => ({
    id: `${name}${new Date(midnight).toISOString().slice(0, 10).replaceAll("-", "")}`,
    calendar: "google" as const,
    seriesId: null,
    title,
    allDay: false,
    startsAt: new Date(midnight + startsAfterMidnight),
    endsAt: new Date(midnight + startsAfterMidnight + lasts),
    declined: false,
    free: false,
  }));
}

export function calendarFrom(environment: Environment): Calendar | null {
  const calendar = environment.GOOGLE_CALENDAR?.trim();
  if (!calendar) return null;
  if (calendar !== "fake") {
    throw new Error(`GOOGLE_CALENDAR is "${calendar}"; leave it out to use Google, or set it to "fake" for development and tests.`);
  }
  return { eventsOf: async (_userId, range) => fakeEventsOn(range) };
}
