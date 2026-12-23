export type CalendarLinkRefusal = "invalid_address" | "not_https" | "not_public" | "not_a_calendar" | "too_large";

export type CalendarLinkFailure = "too_slow" | "too_many_redirects" | "failed";

export type CalendarLinkReading =
  | { outcome: "calendar"; text: string }
  | { outcome: "stopped_working" }
  | { outcome: "unreachable"; reason: CalendarLinkFailure }
  | { outcome: "refused"; reason: CalendarLinkRefusal };

export type ReadCalendarLink = (address: string) => Promise<CalendarLinkReading>;
