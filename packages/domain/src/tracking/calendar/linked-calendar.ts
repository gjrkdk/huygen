import { asMemberUser, type Database } from "@huygen/db";
import { CalendarUnavailable, NoCalendarConnected, NotACalendar, type Calendar, type CalendarRange, type SourcedCalendarEvent } from "./calendar";
import { linksOf, nameToShow, recordStoppedCalendarLink, recordWorkingCalendarLink, type CalendarLinkSource, type StoredLink } from "./calendar-links";
import type { KeptCalendarLinks } from "./kept-calendar-links";

function eachOnceAndBusyWhenAnyCopyIs(events: SourcedCalendarEvent[]) {
  const byId = new Map<string, SourcedCalendarEvent>();
  for (const event of events) {
    const known = byId.get(event.id);
    if (!known || known.free) byId.set(event.id, event);
  }
  return [...byId.values()];
}

async function valuesOnceAllHaveSettled<Value>(promises: Promise<Value>[]) {
  await Promise.allSettled(promises);
  return Promise.all(promises);
}

export function linkedCalendar(database: Database, source: CalendarLinkSource, kept: KeptCalendarLinks): Calendar {
  function feedIn(link: StoredLink, text: string, range: CalendarRange) {
    try {
      return source.feedIn(text, range);
    } catch (error) {
      kept.forgetLink(link.id);
      if (error instanceof NotACalendar) throw new CalendarUnavailable();
      throw error;
    }
  }

  async function readEventsAndRecordState(link: StoredLink, range: CalendarRange): Promise<SourcedCalendarEvent[]> {
    const reading = await kept.readingOf(link, () => source.read(link.address));
    if (reading.outcome === "stopped_working") {
      if (!link.stoppedWorkingAt) await recordStoppedCalendarLink(database, link);
      return [];
    }
    if (reading.outcome !== "calendar") throw new CalendarUnavailable();
    const feed = feedIn(link, reading.text, range);
    const calendarName = nameToShow(feed.name, link.address);
    if (calendarName !== link.name || link.stoppedWorkingAt) await recordWorkingCalendarLink(database, link, calendarName);
    return feed.events.map((event) => ({ ...event, calendar: "link", calendarName }));
  }

  return {
    async eventsOf(userId, range) {
      const links = await asMemberUser(database, userId, (transaction) => linksOf(transaction, { userId }));
      if (links.length === 0) throw new NoCalendarConnected();
      const events = await valuesOnceAllHaveSettled(links.map((link) => readEventsAndRecordState(link, range)));
      return eachOnceAndBusyWhenAnyCopyIs(events.flat());
    },
  };
}
