"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { formatMinutes } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { dayName } from "@/lib/day-name";
import { localDateOf } from "@/lib/local-date";
import { CalendarSuggestionItem, type Suggestion } from "./calendar-suggestion-item";
import type { ProjectOption } from "./project-option";
import { TimeEntryItem } from "./time-entry-item";

type Entry = Parameters<typeof TimeEntryItem>[0]["entry"] & { startsAt: string | null };

interface Day {
  date: string;
  totalMinutes: number;
  entries: Entry[];
}

export type CalendarState = "none" | "connected" | "disconnected";

function suggestionsOn(suggestions: Suggestion[], date: string) {
  return suggestions.filter((suggestion) => suggestion.date === date);
}

function interleavedByStart(entries: Entry[], suggestions: Suggestion[]) {
  const pending = [...suggestions];
  const items: ({ entry: Entry } | { suggestion: Suggestion })[] = [];
  for (const entry of entries) {
    if (entry.startsAt !== null) {
      while (pending.length > 0 && pending[0]!.startsAt < entry.startsAt) items.push({ suggestion: pending.shift()! });
    }
    items.push({ entry });
  }
  return [...items, ...pending.map((suggestion) => ({ suggestion }))];
}

function datesOf(days: Day[], suggestions: Suggestion[]) {
  return [...new Set([...days.map(({ date }) => date), ...suggestions.map(({ date }) => date)])].sort().reverse();
}

type Problem = "disconnected" | "loadFailed";

function useSuggestions(calendar: CalendarState) {
  const [asked, setAsked] = useState<{ date: string; timeZone: string } | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    if (calendar !== "connected") return;
    const day = { date: localDateOf(new Date()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    setAsked(day);
    browserClient()
      .v1["calendar-suggestions"].$get({ query: day })
      .then(async (response) => {
        if (response.ok) setSuggestions((await response.json()).suggestions);
        else setProblem(response.status === 409 ? "disconnected" : "loadFailed");
      })
      .catch(() => setProblem("loadFailed"));
  }, [calendar]);

  return { asked, suggestions, problem, forget: (eventId: string) => setSuggestions((shown) => shown.filter((item) => item.eventId !== eventId)) };
}

export function TimeDays({
  days,
  projects,
  viewer,
  calendar,
  texts,
}: {
  days: Day[];
  projects: ProjectOption[];
  viewer: { userId: string; seesPeople: boolean };
  calendar: CalendarState;
  texts: CalendarTexts;
}) {
  const router = useRouter();
  const { asked, suggestions, problem, forget } = useSuggestions(calendar);

  function decided(eventId: string) {
    return async (response: Response) => {
      if (response.ok) {
        forget(eventId);
        router.refresh();
      }
      return response;
    };
  }

  function suggestionItem(suggestion: Suggestion): ReactNode {
    const day = asked!;
    const suggestionsApi = browserClient().v1["calendar-suggestions"][":eventId"];
    const param = { eventId: suggestion.eventId };
    return (
      <CalendarSuggestionItem
        key={`suggestion-${suggestion.eventId}`}
        suggestion={suggestion}
        projects={projects}
        texts={texts}
        onApprove={(projectId) => suggestionsApi.approve.$post({ param, json: { ...day, projectId } }).then(decided(suggestion.eventId))}
        onIgnore={() => suggestionsApi.ignore.$post({ param, json: day }).then(decided(suggestion.eventId))}
      />
    );
  }

  const dates = datesOf(days, suggestions);
  const shownProblem = calendar === "disconnected" ? "disconnected" : problem;
  const notice = shownProblem && texts[shownProblem];

  return (
    <>
      {notice && (
        <p role="status" className="text-sm text-stone-600">
          {notice}{" "}
          {shownProblem === "disconnected" && (
            <Link href="/profile" className="font-medium text-stone-900 underline">
              {texts.reconnectOnProfile}
            </Link>
          )}
        </p>
      )}
      {dates.length === 0 ? (
        <p className="text-sm text-stone-500">No time entries yet.</p>
      ) : (
        dates.map((date) => {
          const day = days.find((candidate) => candidate.date === date);
          return (
            <section key={date} aria-labelledby={`day-${date}`} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id={`day-${date}`} className="text-lg font-semibold tracking-tight">
                  {dayName(date)}
                </h2>
                {day && <span className="text-sm tabular-nums text-stone-600">Total {formatMinutes(day.totalMinutes)}</span>}
              </div>
              <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
                {interleavedByStart(day?.entries ?? [], suggestionsOn(suggestions, date)).map((item) =>
                  "entry" in item ? (
                    <TimeEntryItem
                      key={item.entry.id}
                      entry={item.entry}
                      projects={projects}
                      showsPerson={viewer.seesPeople || item.entry.person.id !== viewer.userId}
                      ownEntry={item.entry.person.id === viewer.userId}
                    />
                  ) : (
                    suggestionItem(item.suggestion)
                  ),
                )}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}
