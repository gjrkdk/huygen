import { randomUUID } from "node:crypto";
import type { CalendarProvider } from "@huygen/db";
import { NoCalendarConnected, type Calendar, type CalendarEvent, type CalendarRange } from "./calendar";

export interface FakeCalendar extends Calendar {
  connect(userId: string, events: CalendarEvent[]): void;
}

export function calendarEvent(event: Partial<Omit<CalendarEvent, "startsAt" | "endsAt">> & { startsAt: string; endsAt: string }): CalendarEvent {
  return {
    id: randomUUID().replaceAll("-", ""),
    seriesId: null,
    title: "Meeting",
    allDay: false,
    declined: false,
    free: false,
    ...event,
    startsAt: new Date(event.startsAt),
    endsAt: new Date(event.endsAt),
  };
}

function overlaps(event: CalendarEvent, { from, to }: CalendarRange) {
  return event.endsAt > from && event.startsAt < to;
}

export function fakeCalendar(provider: CalendarProvider = "google"): FakeCalendar {
  const calendars = new Map<string, CalendarEvent[]>();
  return {
    connect(userId, events) {
      calendars.set(userId, events);
    },
    async eventsOf(userId, range) {
      const events = calendars.get(userId);
      if (!events) throw new NoCalendarConnected();
      return events.filter((event) => overlaps(event, range)).map((event) => ({ ...event, calendar: provider, calendarName: null }));
    },
  };
}
