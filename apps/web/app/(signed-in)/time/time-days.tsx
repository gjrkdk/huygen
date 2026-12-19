"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { formatMinutes } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { dayItems } from "@/lib/day-items";
import { dayName } from "@/lib/day-name";
import { localDateOf } from "@/lib/local-date";
import { ApproveAllSuggestions } from "./approve-all-suggestions";
import { CalendarSuggestionItem, type Suggestion } from "./calendar-suggestion-item";
import type { ProjectOption } from "./project-option";
import { TimeEntryItem } from "./time-entry-item";

type Entry = Parameters<typeof TimeEntryItem>[0]["entry"] & { startsAt: string | null };

interface Day {
  date: string;
  totalMinutes: number;
  entries: Entry[];
}

export interface CalendarState {
  reads: boolean;
  disconnected: (keyof CalendarTexts["providers"])[];
}

function suggestionsOn(suggestions: Suggestion[], date: string) {
  return suggestions.filter((suggestion) => suggestion.date === date);
}

function datesOf(days: Day[], suggestions: Suggestion[]) {
  return [...new Set([...days.map(({ date }) => date), ...suggestions.map(({ date }) => date)])].sort().reverse();
}

type Problem = "disconnected" | "loadFailed";

function useSuggestions(reads: boolean) {
  const [asked, setAsked] = useState<{ date: string; timeZone: string } | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!reads) return;
    let latest = true;
    const day = { date: localDateOf(new Date()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    setAsked(day);
    browserClient()
      .v1["calendar-suggestions"].$get({ query: day })
      .then(async (response) => {
        if (!response.ok) {
          if (latest) setProblem(response.status === 409 ? "disconnected" : "loadFailed");
          return;
        }
        const { suggestions: fetched } = await response.json();
        if (!latest) return;
        setSuggestions(fetched);
        setProblem(null);
      })
      .catch(() => {
        if (latest) setProblem("loadFailed");
      });
    return () => {
      latest = false;
    };
  }, [reads, reloads]);

  return {
    asked,
    suggestions,
    problem,
    forget: (eventId: string) => setSuggestions((shown) => shown.filter((item) => item.eventId !== eventId)),
    reload: () => setReloads((count) => count + 1),
  };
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
  const { asked, suggestions, problem, forget, reload } = useSuggestions(calendar.reads);

  function refreshed(response: Response) {
    if (response.ok) {
      reload();
      router.refresh();
    }
    return response;
  }

  function decided(eventId: string) {
    return (response: Response) => {
      if (response.ok) forget(eventId);
      return refreshed(response);
    };
  }

  function suggestionItem(suggestion: Suggestion): ReactNode {
    const day = asked!;
    const suggestionsApi = browserClient().v1["calendar-suggestions"][":eventId"];
    const param = { eventId: encodeURIComponent(suggestion.eventId) };
    return (
      <CalendarSuggestionItem
        key={`suggestion-${suggestion.eventId}-${suggestion.projectId}-${suggestion.taskId}`}
        suggestion={suggestion}
        projects={projects}
        texts={texts}
        onApprove={(choice) => suggestionsApi.approve.$post({ param, json: { ...day, ...choice } }).then(decided(suggestion.eventId))}
        onIgnore={() => suggestionsApi.ignore.$post({ param, json: day }).then(decided(suggestion.eventId))}
      />
    );
  }

  function approveAllOn(date: string) {
    return browserClient()
      .v1["calendar-suggestions"]["approve-all"].$post({ json: { date, timeZone: asked!.timeZone } })
      .then(refreshed);
  }

  const dates = datesOf(days, suggestions);
  const disconnectedNotices = calendar.disconnected.map((provider) => texts.providers[provider].disconnected);
  const reconnectNotices = disconnectedNotices.length === 0 && problem === "disconnected" ? [texts.disconnected] : disconnectedNotices;
  const reconnectLink = (
    <Link href="/profile" className="font-medium text-stone-900 underline">
      {texts.reconnectOnProfile}
    </Link>
  );

  return (
    <>
      {reconnectNotices.map((notice) => (
        <p key={notice} role="status" className="text-sm text-stone-600">
          {notice} {reconnectLink}
        </p>
      ))}
      {problem === "loadFailed" && (
        <p role="status" className="text-sm text-stone-600">
          {texts.loadFailed}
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
              {suggestionsOn(suggestions, date).some(({ projectId }) => projectId !== null) && (
                <ApproveAllSuggestions texts={texts} onApproveAll={() => approveAllOn(date)} />
              )}
              <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
                {dayItems(day?.entries ?? [], suggestionsOn(suggestions, date)).map((item) =>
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
