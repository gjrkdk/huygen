import type { EventCalendar } from "@huygen/db";
import type { TimeRange } from "../suggestion";

export interface CalendarEvent {
  id: string;
  seriesId: string | null;
  title: string;
  allDay: boolean;
  startsAt: Date;
  endsAt: Date;
  declined: boolean;
  free: boolean;
}

export type CalendarRange = TimeRange;

export interface CalendarFeed {
  name: string | null;
  events: CalendarEvent[];
}

export interface SourcedCalendarEvent extends CalendarEvent {
  calendar: EventCalendar;
  calendarName: string | null;
}

export interface Calendar {
  eventsOf(userId: string, range: CalendarRange): Promise<SourcedCalendarEvent[]>;
}

export class NoCalendarConnected extends Error {
  constructor() {
    super("No calendar is connected. Connect your calendar from your profile.");
  }
}

export type ReadCalendar = (accessToken: string, range: CalendarRange) => Promise<CalendarEvent[]>;

export class CalendarAccessRefused extends Error {
  constructor() {
    super("The calendar provider no longer accepts Huygen's access.");
  }
}

export class CalendarUnavailable extends Error {
  constructor() {
    super("Your calendar could not be reached. Try again in a moment.");
  }
}

export class NotACalendar extends Error {
  constructor() {
    super("This is not a calendar in the iCalendar format.");
  }
}

export function combinedCalendar(calendars: Calendar[]): Calendar {
  return {
    async eventsOf(userId, range) {
      const read = await Promise.allSettled(calendars.map((calendar) => calendar.eventsOf(userId, range)));
      const failure = read.find((result) => result.status === "rejected" && !(result.reason instanceof NoCalendarConnected));
      if (failure?.status === "rejected") throw failure.reason;
      const connected = read.filter((result) => result.status === "fulfilled");
      if (connected.length === 0) throw new NoCalendarConnected();
      return connected.flatMap(({ value }) => value);
    },
  };
}
