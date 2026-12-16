"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import type { Person } from "@/lib/time-viewer";
import { PersonSelect } from "./person-select";
import type { ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

const unexpectedFailure = "The time entry could not be added. Try again.";

const fieldNames = ["personId", "projectId", "taskId", "date", "duration", "note"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

function clearDurationAndNote(form: HTMLFormElement) {
  const { duration, note } = form.elements as typeof form.elements & {
    duration: HTMLInputElement;
    note: HTMLInputElement;
  };
  duration.value = "";
  note.value = "";
  duration.focus();
}

export function AddTimeEntryForm({
  today,
  projects,
  people,
  personId,
}: {
  today: string;
  projects: ProjectOption[];
  people: Person[] | null;
  personId: string;
}) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const tasks = projects.find((project) => project.id === projectId)?.tasks ?? [];
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const json = {
      personId: String(data.get("personId") ?? personId),
      projectId: String(data.get("projectId")),
      taskId: String(data.get("taskId")),
      date: String(data.get("date")),
      duration: String(data.get("duration")),
      note: String(data.get("note")),
    };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1["time-entries"].$post({ json });
      if (response.ok) {
        clearDurationAndNote(form);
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

  return (
    <form onSubmit={submit} aria-labelledby="add-time-entry" className="flex flex-col gap-4">
      <h2 id="add-time-entry" className="text-lg font-semibold tracking-tight">
        Add a time entry
      </h2>
      {problem.formError}
      {people && (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Person
            <PersonSelect
              key={personId}
              people={people}
              defaultValue={personId}
              {...problem.describedBy("personId")}
              className={inputClass}
            />
          </label>
          {problem.fieldError("personId")}
        </div>
      )}
      <div className="flex flex-col gap-1">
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
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Task
          <TaskSelect key={projectId} tasks={tasks} {...problem.describedBy("taskId")} className={inputClass} />
        </label>
        {problem.fieldError("taskId")}
      </div>
      <div className="flex gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Date
            <input name="date" type="date" defaultValue={today} {...problem.describedBy("date")} className={inputClass} />
          </label>
          {problem.fieldError("date")}
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Duration
            <input name="duration" placeholder="1:30 or 1.5" {...problem.describedBy("duration")} className={inputClass} />
          </label>
          {problem.fieldError("duration")}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Note
          <input name="note" {...problem.describedBy("note")} className={inputClass} />
        </label>
        {problem.fieldError("note")}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Add entry
      </button>
    </form>
  );
}
