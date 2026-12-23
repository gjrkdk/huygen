import type { CalendarLinkReading } from "./calendar-link";

const longestKept = 5 * 60 * 1000;

interface KeptLink {
  id: string;
  userId: string;
}

interface KeptReading {
  userId: string;
  reading: Promise<CalendarLinkReading>;
  dropping?: NodeJS.Timeout;
}

export interface KeptCalendarLinks {
  readingOf(link: KeptLink, read: () => Promise<CalendarLinkReading>): Promise<CalendarLinkReading>;
  forgetLink(id: string): void;
  forgetLinksOf(userId: string): void;
}

export function keptCalendarLinks(): KeptCalendarLinks {
  const keptLinks = new Map<string, KeptReading>();

  function forgetLink(id: string) {
    clearTimeout(keptLinks.get(id)?.dropping);
    keptLinks.delete(id);
  }

  function drop(id: string, kept: KeptReading) {
    if (keptLinks.get(id) === kept) forgetLink(id);
  }

  function dropInTime(id: string, kept: KeptReading) {
    if (keptLinks.get(id) !== kept) return;
    kept.dropping = setTimeout(() => drop(id, kept), longestKept);
    kept.dropping.unref();
  }

  return {
    readingOf({ id, userId }, read) {
      const known = keptLinks.get(id);
      if (known) return known.reading;
      const kept: KeptReading = { userId, reading: read() };
      keptLinks.set(id, kept);
      kept.reading.then(
        ({ outcome }) => (outcome === "calendar" ? dropInTime(id, kept) : drop(id, kept)),
        () => drop(id, kept),
      );
      return kept.reading;
    },

    forgetLink,

    forgetLinksOf(userId) {
      for (const [id, kept] of keptLinks) if (kept.userId === userId) forgetLink(id);
    },
  };
}
