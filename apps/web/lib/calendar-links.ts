import { useCallback, useState } from "react";
import { browserClient } from "./browser-api";

async function loadCalendarLinks() {
  const response = await browserClient().v1.profile["calendar-links"].$get();
  return response.ok ? (await response.json()).links : null;
}

export type CalendarLink = NonNullable<Awaited<ReturnType<typeof loadCalendarLinks>>>[number];

export function useStoppedCalendarLinks(known: CalendarLink[]) {
  const [loaded, setLoaded] = useState<CalendarLink[] | null>(null);
  const reload = useCallback(async () => {
    const links = await loadCalendarLinks().catch(() => null);
    if (links) setLoaded(links);
  }, []);
  const links = known.length === 0 ? known : (loaded ?? known);
  return { stopped: links.filter(({ stoppedWorkingAt }) => stoppedWorkingAt !== null), reload };
}
