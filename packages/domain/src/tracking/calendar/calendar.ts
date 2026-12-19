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

export interface CalendarRange {
  from: Date;
  to: Date;
}

export interface Calendar {
  eventsOf(userId: string, range: CalendarRange): Promise<CalendarEvent[]>;
}

export class NoCalendarConnected extends Error {
  constructor() {
    super("No calendar is connected. Connect your calendar from your profile.");
  }
}

export type ReadGoogleCalendar = (accessToken: string, range: CalendarRange) => Promise<CalendarEvent[]>;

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
