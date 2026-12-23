export type CalendarLinkRefusal = "invalid_address" | "not_https" | "not_public" | "not_a_calendar" | "too_large";

export type CalendarLinkFailure = "too_slow" | "too_many_redirects" | "failed";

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
