"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";
import type { ProjectOption } from "./project-option";
import { RunningTimer, type RunningEntry } from "./running-timer";
import { TaskSelect } from "./task-select";

const fieldNames = ["projectId", "taskId", "date", "note"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function Timer({ running, projects }: { running: RunningEntry | null; projects: ProjectOption[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const tasks = projects.find((project) => project.id === projectId)?.tasks ?? [];
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function send(request: () => Promise<Response>, unexpectedFailure: string, onSuccess?: () => void) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) {
        onSuccess?.();
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const json = {
      projectId: String(data.get("projectId")),
      taskId: String(data.get("taskId")),
      date: localDateOf(new Date()),
      note: String(data.get("note")),
    };
    return send(() => browserClient().v1.timer.$post({ json }), "The timer could not be started. Try again.", () => {
      (form.elements.namedItem("note") as HTMLInputElement).value = "";
    });
  }

  return (
    <section aria-labelledby="timer" className="flex flex-col gap-4">
      <h2 id="timer" className="text-lg font-semibold tracking-tight">
        Timer
      </h2>
      {problem.formError}
      {running?.startsAt && (
        <RunningTimer key={running.startsAt} running={running} startsAt={running.startsAt} projects={projects} />
      )}
      <form onSubmit={start} aria-label="Start a timer" className="flex flex-col gap-4">
        <div className="flex gap-4">
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Project
              <select
                name="projectId"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                {...problem.describedBy("projectId")}
                className={inputClass}
              >
                {projects.length === 0 && <option value="">Add a project first</option>}
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.label}
                  </option>
                ))}
              </select>
            </label>
            {problem.fieldError("projectId")}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Task
              <TaskSelect key={projectId} tasks={tasks} {...problem.describedBy("taskId")} className={inputClass} />
            </label>
            {problem.fieldError("taskId")}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Note
            <input name="note" {...problem.describedBy("note")} className={inputClass} />
          </label>
          {problem.fieldError("note")}
        </div>
        {problem.fieldError("date")}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {running?.startsAt ? "Stop and start a new timer" : "Start timer"}
        </button>
      </form>
    </section>
  );
}
