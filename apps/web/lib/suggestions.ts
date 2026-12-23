import { useEffect, useRef, useState } from "react";
import { browserClient } from "./browser-api";
import { localDateOf } from "./local-date";

interface SuggestionDay {
  date: string;
  timeZone: string;
}

export function dayHere(): SuggestionDay {
  return { date: localDateOf(new Date()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

const quickAnswerMilliseconds = 300;

type Problem = "notConnected" | "loadFailed";

type Loaded<Suggestion, Source, AtSession> = { suggestions: Suggestion[]; unavailableSources?: Source[]; sessionMoments?: AtSession[] } | { problem: Problem };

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

type AnswerOf<Load extends (day: SuggestionDay) => Promise<unknown>> = Extract<Awaited<ReturnType<Load>>, { suggestions: unknown[] }>;

type SuggestionOf<Load extends (day: SuggestionDay) => Promise<unknown>> = AnswerOf<Load>["suggestions"][number];

export type CalendarSuggestion = SuggestionOf<typeof loadCalendarSuggestions>;

export type ActivitySuggestion = SuggestionOf<typeof loadActivitySuggestions>;

export type SessionMoments = AnswerOf<typeof loadActivitySuggestions>["sessionMoments"][number];

export type GapQuestion = Extract<ActivitySuggestion, { kind: "gap_question" }>;

export type SuggestionFromMoments = Exclude<ActivitySuggestion, GapQuestion>;

export function useSuggestions<Suggestion, Source = never, AtSession = never>(
  reads: boolean,
  reloadOnChangeOf: unknown,
  load: (day: SuggestionDay) => Promise<Loaded<Suggestion, Source, AtSession>>,
) {
  const [asked, setAsked] = useState<SuggestionDay | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [sessionMoments, setSessionMoments] = useState<AtSession[]>([]);
  const [unavailableSources, setUnavailableSources] = useState<Source[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(false);
  const newestLoad = useRef(0);

  useEffect(() => {
    if (!reads) return;
    const thisLoad = ++newestLoad.current;
    const day = dayHere();
    setAsked(day);
    const sayLoading = setTimeout(() => setLoading(thisLoad === newestLoad.current), quickAnswerMilliseconds);
    load(day)
      .catch(() => ({ problem: "loadFailed" as const }))
      .then((loaded) => {
        if (thisLoad !== newestLoad.current) return;
        clearTimeout(sayLoading);
        setLoading(false);
        if ("suggestions" in loaded) {
          setSuggestions(loaded.suggestions);
          setSessionMoments(loaded.sessionMoments ?? []);
        }
        setUnavailableSources("suggestions" in loaded ? (loaded.unavailableSources ?? []) : []);
        setProblem("problem" in loaded ? loaded.problem : null);
      });
    return () => {
      clearTimeout(sayLoading);
      newestLoad.current += 1;
    };
  }, [reads, reloadOnChangeOf, load]);

  return {
    asked,
    loading: reads && loading,
    suggestions: reads ? suggestions : [],
    sessionMoments: reads ? sessionMoments : [],
    unavailableSources: reads ? unavailableSources : [],
    problem: reads ? problem : null,
    forget: (isDecided: (suggestion: Suggestion) => boolean) => {
      newestLoad.current += 1;
      setLoading(false);
      setSuggestions((shown) => shown.filter((suggestion) => !isDecided(suggestion)));
    },
  };
}
