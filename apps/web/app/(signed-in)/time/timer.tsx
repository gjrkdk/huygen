"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import type { ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

interface RunningEntry {
  startsAt: string | null;
  note: string | null;
  project: { name: string; client: { name: string } };
  task: { name: string } | null;
}

const fieldNames = ["projectId", "taskId", "date", "note"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

function localDate(moment: Date) {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

function formatElapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

function Elapsed({ startsAt }: { startsAt: string }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);
  return (
    <span aria-label="Elapsed time" className="font-medium tabular-nums">
      {now === undefined ? "" : formatElapsed(now - Date.parse(startsAt))}
    </span>
  );
}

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
      date: localDate(new Date()),
      note: String(data.get("note")),
    };
    return send(() => browserClient().v1.timer.$post({ json }), "The timer could not be started. Try again.", () => {
      (form.elements.namedItem("note") as HTMLInputElement).value = "";
    });
  }

  function stop() {
    return send(() => browserClient().v1.timer.stop.$post(), "The timer could not be stopped. Try again.");
  }

  return (
    <section aria-labelledby="timer" className="flex flex-col gap-4">
      <h2 id="timer" className="text-lg font-semibold tracking-tight">
        Timer
      </h2>
      {problem.formError}
      {running?.startsAt && (
        <div
          role="status"
          aria-label="Running timer"
          className="flex items-center justify-between gap-4 rounded-md border border-stone-200 bg-white px-4 py-3 text-sm"
        >
          <span>
            <span className="font-medium">{running.project.name}</span>
            <span className="text-stone-500"> · {running.project.client.name}</span>
            {running.task && <span className="block text-stone-600">{running.task.name}</span>}
            {running.note && <span className="block text-stone-600">{running.note}</span>}
          </span>
          <span className="flex items-center gap-3">
            <Elapsed key={running.startsAt} startsAt={running.startsAt} />
            <button
              type="button"
              disabled={submitting}
              onClick={stop}
              className="rounded-md bg-stone-900 px-3 py-2 font-medium text-white hover:bg-stone-700 disabled:opacity-60"
            >
              Stop timer
            </button>
          </span>
        </div>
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
          {running ? "Stop and start a new timer" : "Start timer"}
        </button>
      </form>
    </section>
  );
}
