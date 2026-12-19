"use client";

import { useState, type FormEvent } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "./project-option";

export interface Suggestion {
  eventId: string;
  title: string;
  date: string;
  start: string;
  end: string;
  minutes: number;
  startsAt: string;
}

const fieldNames = ["projectId"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 text-stone-900 aria-invalid:border-red-700";
const buttonClass = "rounded-md border border-stone-300 bg-white px-2 py-1 font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function CalendarSuggestionItem({
  suggestion,
  projects,
  texts,
  onApprove,
  onIgnore,
}: {
  suggestion: Suggestion;
  projects: ProjectOption[];
  texts: CalendarTexts;
  onApprove: (projectId: string) => Promise<Response>;
  onIgnore: () => Promise<Response>;
}) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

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
    const projectId = String(new FormData(event.currentTarget).get("projectId"));
    return send(() => onApprove(projectId), texts.approveFailed);
  }

  const title = suggestion.title || texts.noTitle;

  return (
    <li aria-label={`${texts.suggested}: ${title}`} className="flex flex-col gap-2 bg-stone-50 px-4 py-3 text-sm text-stone-500">
      <div className="flex items-baseline justify-between gap-4">
        <span>
          <span className="block text-xs uppercase tracking-wide">{texts.suggested}</span>
          <span className="font-medium text-stone-600">{title}</span>
          <span className="block">
            {suggestion.start} {texts.to} {suggestion.end}
          </span>
        </span>
        <span className="font-medium tabular-nums">{formatMinutes(suggestion.minutes)}</span>
      </div>
      {problem.formError}
      <form onSubmit={approve} className="flex flex-wrap items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1">
            {texts.project}
            <select name="projectId" required defaultValue="" {...problem.describedBy("projectId")} className={inputClass}>
              <option value="" disabled>
                {texts.chooseProject}
              </option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.label}
                </option>
              ))}
            </select>
          </label>
          {problem.fieldError("projectId")}
        </div>
        <button type="submit" disabled={submitting} className={buttonClass}>
          {texts.approve}
        </button>
        <button type="button" disabled={submitting} onClick={() => send(onIgnore, texts.ignoreFailed)} className={buttonClass}>
          {texts.ignore}
        </button>
      </form>
    </li>
  );
}
