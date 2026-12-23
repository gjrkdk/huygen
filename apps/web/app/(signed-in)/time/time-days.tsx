"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import { formatMinutes } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import type { ActivityTexts } from "@/lib/activity-texts";
import { useAgentDays } from "@/lib/agent-days";
import type { AgentSessionTexts } from "@/lib/agent-session-texts";
import type { CalendarLinkTexts } from "@/lib/calendar-link-texts";
import { useStoppedCalendarLinks, type CalendarLink } from "@/lib/calendar-links";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { dayItems } from "@/lib/day-items";
import { dayName } from "@/lib/day-name";
import { loadActivitySuggestions, loadCalendarSuggestions, useSuggestions, type ActivitySuggestion, type CalendarSuggestion, type GapQuestion, type SuggestionFromMoments } from "@/lib/suggestions";
import { ActivityMoments } from "./activity-moments";
import { AgentSessions } from "./agent-sessions";
import { ApproveAllSuggestions } from "./approve-all-suggestions";
import { NeverSuggestPlace } from "./never-suggest-place";
import type { ProjectOption } from "./project-option";
import { SuggestionItem, type SuggestionChoice } from "./suggestion-item";
import { TimeEntryItem } from "./time-entry-item";

type Entry = Parameters<typeof TimeEntryItem>[0]["entry"] & { startsAt: string | null };

interface Day {
  date: string;
  totalMinutes: number;
  entries: Entry[];
}

export interface CalendarState {
  reads: boolean;
  links: CalendarLink[];
  disconnected: (keyof CalendarTexts["providers"])[];
}

type Suggestion = { calendar: CalendarSuggestion; startsAt: string } | { activity: ActivitySuggestion; startsAt: string };

function on<Dated extends { date: string }>(date: string, dated: Dated[]) {
  return dated.filter((item) => item.date === date);
}

function datesOf(...dated: { date: string }[][]) {
  return [...new Set(dated.flat().map(({ date }) => date))].sort().reverse();
}

export function TimeDays({
  days,
  projects,
  viewer,
  calendar,
  ownView,
  texts,
  linkTexts,
  activityTexts,
  agentTexts,
}: {
  days: Day[];
  projects: ProjectOption[];
  viewer: { userId: string; seesPeople: boolean };
  calendar: CalendarState;
  ownView: boolean;
  texts: CalendarTexts;
  linkTexts: CalendarLinkTexts;
  activityTexts: ActivityTexts;
  agentTexts: AgentSessionTexts;
}) {
  const router = useRouter();
  const hasLinks = calendar.links.length > 0;
  const { stopped: stoppedLinks, reload: reloadLinks } = useStoppedCalendarLinks(calendar.links);
  const loadSuggestionsThenLinks = useCallback(
    async (day: Parameters<typeof loadCalendarSuggestions>[0]) => {
      try {
        return await loadCalendarSuggestions(day);
      } finally {
        if (hasLinks) void reloadLinks();
      }
    },
    [hasLinks, reloadLinks],
  );
  const fromCalendar = useSuggestions(calendar.reads, days, loadSuggestionsThenLinks);
  const fromActivity = useSuggestions(ownView, days, loadActivitySuggestions);
  const fromAgents = useAgentDays(ownView, days);

  function refreshed(response: Response) {
    if (response.ok) router.refresh();
    return response;
  }

  function decided(forget: () => void) {
    return (response: Response) => {
      if (response.ok) forget();
      return refreshed(response);
    };
  }

  function calendarItem(suggestion: CalendarSuggestion): ReactNode {
    const day = fromCalendar.asked!;
    const suggestionsApi = browserClient().v1["calendar-suggestions"][":eventId"];
    const param = { eventId: encodeURIComponent(suggestion.eventId) };
    const removed = decided(() => fromCalendar.forget(({ eventId }) => eventId === suggestion.eventId));
    return (
      <SuggestionItem
        key={`suggestion-${suggestion.eventId}-${suggestion.projectId}-${suggestion.taskId}`}
        origin={suggestion.calendarName === null ? texts.suggested : `${texts.suggested} ${suggestion.calendarName}`}
        suggestion={{ ...suggestion, title: suggestion.title || texts.noTitle, note: suggestion.title, times: suggestion }}
        projects={projects}
        texts={texts}
        onApprove={(choice) => suggestionsApi.approve.$post({ param, json: { ...day, ...choice } }).then(removed)}
        onIgnore={() => suggestionsApi.ignore.$post({ param, json: day }).then(removed)}
      />
    );
  }

  function activityRequests({ id }: ActivitySuggestion) {
    const day = fromActivity.asked!;
    const suggestionsApi = browserClient().v1["activity-suggestions"][":id"];
    const param = { id };
    const removed = decided(() => fromActivity.forget((suggestion) => suggestion.id === id));
    return {
      onApprove: (choice: SuggestionChoice) => suggestionsApi.approve.$post({ param, json: { ...day, ...choice } }).then(removed),
      onIgnore: () => suggestionsApi.ignore.$post({ param, json: day }).then(removed),
      onNeverSuggest: ({ kind, id: placeId }: SuggestionFromMoments["places"][number]) =>
        suggestionsApi["never-suggest"].$post({ param, json: { ...day, place: { kind, id: placeId } } }).then(removed),
    };
  }

  function gapItem(gap: GapQuestion): ReactNode {
    const { onApprove, onIgnore } = activityRequests(gap);
    return (
      <SuggestionItem
        key={`${gap.id}-${gap.projectId}-${gap.taskId}`}
        origin={activityTexts.inBetween}
        suggestion={{ ...gap, title: projects.find(({ id }) => id === gap.projectId)?.label ?? texts.noTitle, note: "", times: gap }}
        projects={projects}
        texts={texts}
        onApprove={onApprove}
        onIgnore={onIgnore}
      />
    );
  }

  function activityItem(suggestion: SuggestionFromMoments): ReactNode {
    const { onApprove, onIgnore, onNeverSuggest } = activityRequests(suggestion);
    const isBlock = suggestion.kind === "block";
    return (
      <SuggestionItem
        key={`${suggestion.id}-${suggestion.projectId}-${suggestion.taskId}`}
        origin={isBlock ? activityTexts.suggested : activityTexts.howLong}
        suggestion={{
          ...suggestion,
          title: suggestion.note ?? ((!isBlock && suggestion.moments[0]!.title) || suggestion.places[0]!.name),
          note: suggestion.note ?? "",
          times: isBlock ? suggestion : null,
        }}
        projects={projects}
        texts={texts}
        onApprove={onApprove}
        onIgnore={onIgnore}
      >
        <ActivityMoments label={activityTexts.moments} moments={suggestion.moments} texts={activityTexts} />
        {suggestion.places.map((place) => (
          <NeverSuggestPlace
            key={`${place.kind}-${place.id}`}
            place={place}
            texts={activityTexts}
            onNeverSuggest={() => onNeverSuggest(place)}
          />
        ))}
      </SuggestionItem>
    );
  }

  function suggestionsOn(date: string): Suggestion[] {
    return [
      ...on(date, fromCalendar.suggestions).map((suggestion) => ({ calendar: suggestion, startsAt: suggestion.startsAt })),
      ...on(date, fromActivity.suggestions).map((suggestion) => ({
        activity: suggestion,
        startsAt: suggestion.kind === "moment_question" ? suggestion.moments[0]!.at : suggestion.startsAt,
      })),
    ];
  }

  function approveAllOn(date: string) {
    return browserClient()
      .v1.suggestions["approve-all"].$post({ json: { date, timeZone: (fromCalendar.asked ?? fromActivity.asked)!.timeZone } })
      .then(refreshed);
  }

  const dates = datesOf(days, fromCalendar.suggestions, fromActivity.suggestions, fromAgents.days);
  const disconnectedNotices = calendar.disconnected.map((provider) => texts.providers[provider].disconnected);
  const reconnectNotices = disconnectedNotices.length === 0 && fromCalendar.problem === "notConnected" ? [texts.disconnected] : disconnectedNotices;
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
      {stoppedLinks.map(({ id, name }) => (
        <p key={id} role="status" className="text-sm text-stone-600">
          {linkTexts.stoppedWorking} {name}.{" "}
          <Link href="/profile" className="font-medium text-stone-900 underline">
            {linkTexts.seeProfile}
          </Link>
        </p>
      ))}
      {fromCalendar.problem === "loadFailed" && (
        <p role="status" className="text-sm text-stone-600">
          {texts.loadFailed}
        </p>
      )}
      {fromActivity.loading && (
        <p role="status" className="text-sm text-stone-600">
          {activityTexts.loading}
        </p>
      )}
      {fromActivity.problem === "loadFailed" && (
        <p role="status" className="text-sm text-stone-600">
          {activityTexts.loadFailed}
        </p>
      )}
      {fromActivity.unavailableSources.map((source) => (
        <p key={source} role="status" className="text-sm text-stone-600">
          {activityTexts.sourcesUnavailable[source]}
        </p>
      ))}
      {fromAgents.loadFailed && (
        <p role="status" className="text-sm text-stone-600">
          {agentTexts.loadFailed}
        </p>
      )}
      {dates.length === 0 ? (
        <p className="text-sm text-stone-500">No time entries yet.</p>
      ) : (
        dates.map((date) => {
          const day = days.find((candidate) => candidate.date === date);
          const items = dayItems(day?.entries ?? [], suggestionsOn(date));
          return (
            <section key={date} aria-labelledby={`day-${date}`} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id={`day-${date}`} className="text-lg font-semibold tracking-tight">
                  {dayName(date)}
                </h2>
                {day && <span className="text-sm tabular-nums text-stone-600">Total {formatMinutes(day.totalMinutes)}</span>}
              </div>
              {[...on(date, fromCalendar.suggestions), ...on(date, fromActivity.suggestions).filter(({ kind }) => kind === "block")].some(({ projectId }) => projectId !== null) && (
                <ApproveAllSuggestions texts={texts} onApproveAll={() => approveAllOn(date)} />
              )}
              {items.length > 0 && (
                <ul className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white">
                  {items.map((item) =>
                    "entry" in item ? (
                      <TimeEntryItem
                        key={item.entry.id}
                        entry={item.entry}
                        projects={projects}
                        showsPerson={viewer.seesPeople || item.entry.person.id !== viewer.userId}
                        ownEntry={item.entry.person.id === viewer.userId}
                      />
                    ) : "calendar" in item.suggestion ? (
                      calendarItem(item.suggestion.calendar)
                    ) : item.suggestion.activity.kind === "gap_question" ? (
                      gapItem(item.suggestion.activity)
                    ) : (
                      activityItem(item.suggestion.activity)
                    ),
                  )}
                </ul>
              )}
              {on(date, fromAgents.days).map((agentDay) => (
                <AgentSessions
                  key={date}
                  day={agentDay}
                  sessionMoments={on(date, fromActivity.sessionMoments)}
                  projects={projects}
                  placeTexts={{ agent: agentTexts, activity: activityTexts, hour: texts }}
                />
              ))}
            </section>
          );
        })
      )}
    </>
  );
}
