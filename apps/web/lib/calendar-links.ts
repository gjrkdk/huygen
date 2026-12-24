import { useCallback, useRef, useState } from "react";
import { browserClient } from "./browser-api";

async function loadCalendarLinks() {
  const response = await browserClient().v1.profile["calendar-links"].$get();
  return response.ok ? (await response.json()).links : null;
}

export type CalendarLink = NonNullable<Awaited<ReturnType<typeof loadCalendarLinks>>>[number];

export function useStoppedCalendarLinks(known: CalendarLink[]) {
  const [loaded, setLoaded] = useState<CalendarLink[] | null>(null);
  const newestLoad = useRef(0);
  const hasLinks = known.length > 0;
  const reload = useCallback(async () => {
    if (!hasLinks) return;
    const thisLoad = ++newestLoad.current;
    const links = await loadCalendarLinks().catch(() => null);
    if (links && thisLoad === newestLoad.current) setLoaded(links);
  }, [hasLinks]);
  const links = hasLinks ? (loaded ?? known) : [];
  return { stopped: links.filter(({ stoppedWorkingAt }) => stoppedWorkingAt !== null), reload };
}
