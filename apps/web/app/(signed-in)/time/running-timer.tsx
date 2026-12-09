"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { tasksToChooseFrom, type ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

export interface RunningEntry {
  startsAt: string | null;
  minutesBeforeRun: number;
  note: string | null;
  project: { id: string; name: string; client: { name: string } };
  task: { id: string; name: string } | null;
}

const fieldNames = ["projectId", "taskId", "note"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 font-normal aria-invalid:border-red-700";
const buttonClass = "rounded-md border border-stone-300 px-3 py-2 font-medium hover:bg-stone-100 disabled:opacity-60";

const pad = (part: number) => String(part).padStart(2, "0");

function formatElapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

function Elapsed({ startsAt, minutesBeforeRun }: { startsAt: string; minutesBeforeRun: number }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);
  return (
    <span aria-label="Elapsed time" className="font-medium tabular-nums">
      {now === undefined ? "" : formatElapsed(minutesBeforeRun * 60_000 + now - Date.parse(startsAt))}
    </span>
  );
}

export function RunningTimer({
  running,
  startsAt,
  projects,
}: {
  running: RunningEntry;
  startsAt: string;
  projects: ProjectOption[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [projectId, setProjectId] = useState(running.project.id);
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function send(request: () => Promise<Response>, unexpectedFailure: string) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) {
        setEditing(false);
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

  function stop() {
    return send(() => browserClient().v1.timer.stop.$post(), "The timer could not be stopped. Try again.");
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = {
      projectId: String(data.get("projectId")),
      taskId: String(data.get("taskId")),
      note: String(data.get("note")),
    };
    return send(() => browserClient().v1.timer.$patch({ json }), "The running entry could not be changed. Try again.");
  }

  return (
    <div
      role="status"
      aria-label="Running timer"
      className="flex flex-col gap-3 rounded-md border border-stone-200 bg-white px-4 py-3 text-sm"
    >
      <div className="flex items-center justify-between gap-4">
        <span>
          <span className="font-medium">{running.project.name}</span>
          <span className="text-stone-500"> · {running.project.client.name}</span>
          {running.task && <span className="block text-stone-600">{running.task.name}</span>}
          {running.note && <span className="block text-stone-600">{running.note}</span>}
        </span>
        <span className="flex items-center gap-3">
          <Elapsed key={startsAt} startsAt={startsAt} minutesBeforeRun={running.minutesBeforeRun} />
          {!editing && (
            <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
              Edit
            </button>
          )}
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
      {problem.formError}
      {editing && (
        <form onSubmit={save} aria-label="Change the running entry" className="flex flex-wrap items-end gap-2">
          <div className="flex basis-full flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Project
              <select
                name="projectId"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                {...problem.describedBy("projectId")}
                className={inputClass}
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.label}
                  </option>
                ))}
              </select>
            </label>
            {problem.fieldError("projectId")}
          </div>
          <div className="flex basis-full flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Task
              <TaskSelect
                key={projectId}
                tasks={tasksToChooseFrom(running, projects, projectId)}
                defaultValue={projectId === running.project.id ? (running.task?.id ?? "") : ""}
                {...problem.describedBy("taskId")}
                className={inputClass}
              />
            </label>
            {problem.fieldError("taskId")}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Note
              <input name="note" defaultValue={running.note ?? ""} {...problem.describedBy("note")} className={inputClass} />
            </label>
            {problem.fieldError("note")}
          </div>
          <button type="submit" disabled={submitting} className={buttonClass}>
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setProjectId(running.project.id);
              problem.clear();
            }}
            className={buttonClass}
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
