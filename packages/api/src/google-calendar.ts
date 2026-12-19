import { CalendarAccessRefused, CalendarUnavailable, type CalendarEvent, type ReadGoogleCalendar } from "@huygen/domain";

const officialApi = "https://www.googleapis.com/calendar/v3";
const timeoutMilliseconds = 30_000;
const mostPerPage = "2500";

interface GoogleTime {
  date?: string;
  dateTime?: string;
}

interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  recurringEventId?: string;
  transparency?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  attendees?: { self?: boolean; responseStatus?: string }[];
}

interface GooglePage {
  items?: GoogleEvent[];
  nextPageToken?: string;
}

function momentOf(time: GoogleTime) {
  return new Date(time.dateTime ?? `${time.date}T00:00:00Z`);
}

function eventOf(event: GoogleEvent): CalendarEvent {
  return {
    id: event.id,
    seriesId: event.recurringEventId ?? null,
    title: event.summary?.trim() ?? "",
    allDay: event.start?.dateTime === undefined,
    startsAt: momentOf(event.start!),
    endsAt: momentOf(event.end!),
    declined: event.attendees?.some((attendee) => attendee.self && attendee.responseStatus === "declined") ?? false,
    free: event.transparency === "transparent",
  };
}

function hasTimes(event: GoogleEvent) {
  return event.status !== "cancelled" && event.start !== undefined && event.end !== undefined;
}

export function googleCalendarReader(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi): ReadGoogleCalendar {
  async function page(accessToken: string, query: URLSearchParams): Promise<GooglePage> {
    const response = await fetchImplementation(`${baseUrl}/calendars/primary/events?${query}`, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw new CalendarUnavailable();
    });
    if (response.status === 401) throw new CalendarAccessRefused();
    if (!response.ok) throw new CalendarUnavailable();
    return (await response.json()) as GooglePage;
  }

  return async (accessToken, { from, to }) => {
    const events: CalendarEvent[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: mostPerPage,
        eventTypes: "default",
        ...(pageToken ? { pageToken } : {}),
      });
      const answer = await page(accessToken, query);
      events.push(...(answer.items ?? []).filter(hasTimes).map(eventOf));
      pageToken = answer.nextPageToken;
    } while (pageToken);
    return events;
  };
}
