import { useEffect, useRef, useState } from "react";
import { browserClient } from "./browser-api";
import { localDateOf } from "./local-date";

interface SuggestionDay {
  date: string;
  timeZone: string;
}

type Problem = "notConnected" | "loadFailed";

type Loaded<Suggestion> = { suggestions: Suggestion[] } | { problem: Problem };

function problemOf({ status }: { status: number }): { problem: Problem } {
  return { problem: status === 409 ? "notConnected" : "loadFailed" };
}

export async function loadCalendarSuggestions(day: SuggestionDay) {
  const response = await browserClient().v1["calendar-suggestions"].$get({ query: day });
  return response.ok ? response.json() : problemOf(response);
}

export async function loadActivitySuggestions(day: SuggestionDay) {
  const response = await browserClient().v1["activity-suggestions"].$get({ query: day });
  return response.ok ? response.json() : problemOf(response);
}

type SuggestionOf<Load extends (day: SuggestionDay) => Promise<unknown>> = Extract<Awaited<ReturnType<Load>>, { suggestions: unknown[] }>["suggestions"][number];

export type CalendarSuggestion = SuggestionOf<typeof loadCalendarSuggestions>;

export type ActivitySuggestion = SuggestionOf<typeof loadActivitySuggestions>;

export type GapQuestion = Extract<ActivitySuggestion, { kind: "gap_question" }>;

export type SuggestionFromMoments = Exclude<ActivitySuggestion, GapQuestion>;

export function useSuggestions<Suggestion>(reads: boolean, reloadOnChangeOf: unknown, load: (day: SuggestionDay) => Promise<Loaded<Suggestion>>) {
  const [asked, setAsked] = useState<SuggestionDay | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const newestLoad = useRef(0);

  useEffect(() => {
    if (!reads) return;
    const thisLoad = ++newestLoad.current;
    const day = { date: localDateOf(new Date()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    setAsked(day);
    load(day)
      .catch(() => ({ problem: "loadFailed" as const }))
      .then((loaded) => {
        if (thisLoad !== newestLoad.current) return;
        if ("suggestions" in loaded) setSuggestions(loaded.suggestions);
        setProblem("problem" in loaded ? loaded.problem : null);
      });
    return () => {
      newestLoad.current += 1;
    };
  }, [reads, reloadOnChangeOf, load]);

  return {
    asked,
    suggestions: reads ? suggestions : [],
    problem: reads ? problem : null,
    forget: (isDecided: (suggestion: Suggestion) => boolean) => {
      newestLoad.current += 1;
      setSuggestions((shown) => shown.filter((suggestion) => !isDecided(suggestion)));
    },
  };
}
