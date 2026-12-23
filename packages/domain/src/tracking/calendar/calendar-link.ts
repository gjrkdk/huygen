export const calendarLinkRefusals = ["invalid_address", "not_https", "not_public", "not_a_calendar", "too_large"] as const;

export type CalendarLinkRefusal = (typeof calendarLinkRefusals)[number];

export const calendarLinkFailures = ["too_slow", "too_many_redirects", "failed"] as const;

export type CalendarLinkFailure = (typeof calendarLinkFailures)[number];

export type CalendarLinkReading =
  | { outcome: "calendar"; text: string }
  | { outcome: "stopped_working" }
  | { outcome: "unreachable"; reason: CalendarLinkFailure }
  | { outcome: "refused"; reason: CalendarLinkRefusal };

export type ReadCalendarLink = (address: string) => Promise<CalendarLinkReading>;

const webcalScheme = /^webcal:\/\//i;

export function urlOfCalendarLink(address: string, base?: URL) {
  const secured = address.trim().replace(webcalScheme, "https://");
  return URL.canParse(secured, base?.href) ? new URL(secured, base) : null;
}
