import { CalendarAccessRefused, CalendarUnavailable, type CalendarEvent, type ReadCalendar } from "@huygen/domain";

const officialApi = "https://graph.microsoft.com/v1.0";
const timeoutMilliseconds = 30_000;
const mostPerPage = "1000";
const fields = "id,subject,isAllDay,isCancelled,showAs,responseStatus,seriesMasterId,start,end";

interface GraphTime {
  dateTime: string;
  timeZone?: string;
}

interface GraphEvent {
  id: string;
  subject?: string | null;
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  seriesMasterId?: string | null;
  responseStatus?: { response?: string } | null;
  start?: GraphTime | null;
  end?: GraphTime | null;
}

interface GraphPage {
  value?: GraphEvent[];
  "@odata.nextLink"?: string;
}

const withOffset = /(Z|[+-]\d{2}:\d{2})$/;

function momentOf({ dateTime }: GraphTime) {
  return new Date(withOffset.test(dateTime) ? dateTime : `${dateTime}Z`);
}

function eventOf(event: GraphEvent): CalendarEvent {
  return {
    id: event.id,
    seriesId: event.seriesMasterId ?? null,
    title: event.subject?.trim() ?? "",
    allDay: event.isAllDay ?? false,
    startsAt: momentOf(event.start!),
    endsAt: momentOf(event.end!),
    declined: event.responseStatus?.response === "declined",
    free: event.showAs === "free",
  };
}

function hasTimes(event: GraphEvent) {
  return !event.isCancelled && Boolean(event.start?.dateTime) && Boolean(event.end?.dateTime);
}

export function microsoftCalendarReader(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi): ReadCalendar {
  async function page(accessToken: string, url: string): Promise<GraphPage> {
    const response = await fetchImplementation(url, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
        prefer: `outlook.timezone="UTC", IdType="ImmutableId", odata.maxpagesize=${mostPerPage}`,
      },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw new CalendarUnavailable();
    });
    if (response.status === 401) throw new CalendarAccessRefused();
    if (!response.ok) throw new CalendarUnavailable();
    return (await response.json()) as GraphPage;
  }

  return async (accessToken, { from, to }) => {
    const query = new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $select: fields });
    const events: CalendarEvent[] = [];
    let next: string | undefined = `${baseUrl}/me/calendarView?${query}`;
    while (next) {
      const answer = await page(accessToken, next);
      events.push(...(answer.value ?? []).filter(hasTimes).map(eventOf));
      next = answer["@odata.nextLink"];
      if (next && new URL(next).origin !== new URL(baseUrl).origin) throw new CalendarUnavailable();
    }
    return events;
  };
}
