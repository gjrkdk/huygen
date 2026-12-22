"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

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

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 text-stone-900 aria-invalid:border-red-700";
const buttonClass = "rounded-md border border-stone-300 bg-white px-2 py-1 font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

function knownProject(projects: ProjectOption[], projectId: string | null) {
  return projects.some((project) => project.id === projectId) ? projectId! : "";
}

function changesOf(data: FormData, suggestion: SuggestedHour, changing: boolean) {
  if (!changing) return {};
  const [start, end, note] = [data.get("start"), data.get("end"), data.get("note")].map(String) as [string, string, string];
  const times = start !== (suggestion.times?.start ?? "") || end !== (suggestion.times?.end ?? "") ? { start, end } : {};
  const duration = String(data.get("duration") ?? "").trim();
  return { ...times, ...(duration ? { duration } : {}), ...(note !== suggestion.note ? { note } : {}) };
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
  const [projectId, setProjectId] = useState(knownProject(projects, suggestion.projectId));
  const tasks = projects.find((project) => project.id === projectId)?.tasks ?? [];
  const suggestedTask = projectId === suggestion.projectId && tasks.some((task) => task.id === suggestion.taskId) ? suggestion.taskId! : "";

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
    const choice = { projectId: String(data.get("projectId")), taskId: String(data.get("taskId") ?? "") || null, ...changesOf(data, suggestion, changing) };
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
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1">
            {texts.project}
            <select
              name="projectId"
              required
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              {...problem.describedBy("projectId")}
              className={inputClass}
            >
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
        {tasks.length > 0 && (
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1">
              {texts.task}
              <TaskSelect key={projectId} tasks={tasks} none={texts.noTask} defaultValue={suggestedTask} {...problem.describedBy("taskId")} className={inputClass} />
            </label>
            {problem.fieldError("taskId")}
          </div>
        )}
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
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1">
                {texts.start}
                <input name="start" type="time" required={times !== null} defaultValue={times?.start} {...problem.describedBy("start")} className={inputClass} />
              </label>
              {problem.fieldError("start")}
            </div>
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1">
                {texts.end}
                <input name="end" type="time" required={times !== null} defaultValue={times?.end} {...problem.describedBy("end")} className={inputClass} />
              </label>
              {problem.fieldError("end")}
            </div>
            <div className="flex basis-full flex-col gap-1">
              <label className="flex flex-col gap-1">
                {texts.note}
                <input name="note" defaultValue={suggestion.note} {...problem.describedBy("note")} className={inputClass} />
              </label>
              {problem.fieldError("note")}
            </div>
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
