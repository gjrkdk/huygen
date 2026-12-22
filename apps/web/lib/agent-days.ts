import { useEffect, useState } from "react";
import { browserClient } from "./browser-api";
import { dayHere } from "./suggestions";

async function loadAgentDays() {
  const response = await browserClient().v1["agent-sessions"].$get({ query: dayHere() });
  return response.ok ? (await response.json()).days : null;
}

export type AgentDay = NonNullable<Awaited<ReturnType<typeof loadAgentDays>>>[number];

export function useAgentDays(reads: boolean, reloadOnChangeOf: unknown) {
  const [days, setDays] = useState<AgentDay[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!reads) return;
    let outdated = false;
    loadAgentDays()
      .catch(() => null)
      .then((loaded) => {
        if (outdated) return;
        if (loaded) setDays(loaded);
        setLoadFailed(!loaded);
      });
    return () => {
      outdated = true;
    };
  }, [reads, reloadOnChangeOf]);

  return { days: reads ? days : [], loadFailed: reads && loadFailed };
}
