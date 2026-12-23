"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import { destinationIn, DestinationFields, inputClass } from "./destination-fields";
import type { ProjectOption } from "./project-option";
import { changedTimesAndNoteIn, TimesAndNoteFields } from "./times-and-note-fields";

export interface SuggestedHour {
  title: string;
  note: string;
  times: { start: string; end: string; minutes: number } | null;
  projectId: string | null;
  taskId: string | null;
}

export interface SuggestionChoice {
  projectId: string;
  taskId: string | null;
  start?: string;
  end?: string;
  duration?: string;
  note?: string;
}

const fieldNames = ["projectId", "taskId", "start", "end", "duration", "note"] as const;

const buttonClass = "rounded-md border border-stone-300 bg-white px-2 py-1 font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

function changesOf(data: FormData, suggestion: SuggestedHour, changing: boolean) {
  if (!changing) return {};
  const duration = String(data.get("duration") ?? "").trim();
  return { ...changedTimesAndNoteIn(data, suggestion), ...(duration ? { duration } : {}) };
}

export function SuggestionItem({
  origin,
  suggestion,
  projects,
  texts,
  onApprove,
  onIgnore,
  children,
}: {
  origin: string;
  suggestion: SuggestedHour;
  projects: ProjectOption[];
  texts: CalendarTexts;
  onApprove: (choice: SuggestionChoice) => Promise<Response>;
  onIgnore: () => Promise<Response>;
  children?: ReactNode;
}) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const { times } = suggestion;
  const [changing, setChanging] = useState(times === null);

  async function send(request: () => Promise<Response>, unexpectedFailure: string) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (!response.ok) await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    }
    setSubmitting(false);
  }

  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const choice = { ...destinationIn(data), ...changesOf(data, suggestion, changing) };
    return send(() => onApprove(choice), texts.approveFailed);
  }

  return (
    <li aria-label={`${origin}: ${suggestion.title}`} className="flex flex-col gap-2 bg-stone-50 px-4 py-3 text-sm text-stone-500">
      <div className="flex items-baseline justify-between gap-4">
        <span>
          <span className="block text-xs uppercase tracking-wide">{origin}</span>
          <span className="font-medium text-stone-600">{suggestion.title}</span>
          {times && (
            <span className="block">
              {times.start} {texts.to} {times.end}
            </span>
          )}
        </span>
        {times && <span className="font-medium tabular-nums">{formatMinutes(times.minutes)}</span>}
      </div>
      {children}
      {problem.formError}
      <form onSubmit={approve} className="flex flex-wrap items-end gap-2">
        <DestinationFields projects={projects} remembered={suggestion} problem={problem} texts={texts} />
        {changing && (
          <>
            {!times && (
              <>
                <div className="flex flex-col gap-1">
                  <label className="flex flex-col gap-1">
                    {texts.duration}
                    <input name="duration" placeholder={texts.durationExample} {...problem.describedBy("duration")} className={inputClass} />
                  </label>
                  {problem.fieldError("duration")}
                </div>
                <span className="py-1">{texts.orTimes}</span>
              </>
            )}
            <TimesAndNoteFields suggested={suggestion} problem={problem} texts={texts} />
          </>
        )}
        <button type="submit" disabled={submitting} className={buttonClass}>
          {texts.approve}
        </button>
        {!changing && (
          <button type="button" disabled={submitting} onClick={() => setChanging(true)} className={buttonClass}>
            {texts.change}
          </button>
        )}
        <button type="button" disabled={submitting} onClick={() => send(onIgnore, texts.ignoreFailed)} className={buttonClass}>
          {texts.ignore}
        </button>
      </form>
    </li>
  );
}
