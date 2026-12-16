"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { formatInvoicedElsewhere, formatMinutes, formatMoney, formatTimeEntrySource } from "@huygen/api/format";
import { useFormProblem } from "@/lib/form-problem";
import { useLocalToday } from "@/lib/local-date";
import { tasksToChooseFrom, type ProjectOption } from "./project-option";
import { TaskSelect } from "./task-select";

interface Entry {
  id: string;
  date: string;
  durationMinutes: number | null;
  minutesBeforeRun: number;
  note: string | null;
  person: { id: string; name: string };
  project: { id: string; name: string; client: { name: string } };
  hourlyRate?: { amount: number; currency: string };
  task: { id: string; name: string; billable: boolean } | null;
  onInvoice: boolean;
  invoicedElsewhere: { tool: string; number: string | null } | null;
  source: Parameters<typeof formatTimeEntrySource>[0]["source"];
  sourceApp: string | null;
}

const minutesInADay = 24 * 60;

const fieldNames = ["projectId", "taskId", "date", "duration", "note"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";
const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

export function TimeEntryItem({
  entry,
  projects,
  showsPerson,
  ownEntry,
}: {
  entry: Entry;
  projects: ProjectOption[];
  showsPerson: boolean;
  ownEntry: boolean;
}) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(entry.project.id);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const today = useLocalToday();
  const source = formatTimeEntrySource(entry);

  async function send(request: () => Promise<Response>, unexpectedFailure: string) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) {
        setEditing(false);
        setConfirmingDelete(false);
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

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = {
      projectId: String(data.get("projectId")),
      taskId: String(data.get("taskId")),
      date: String(data.get("date")),
      duration: String(data.get("duration")),
      note: String(data.get("note")),
    };
    return send(
      () => browserClient().v1["time-entries"][":id"].$put({ param: { id: entry.id }, json }),
      "The time entry could not be changed. Try again.",
    );
  }

  function resume() {
    return send(
      () => browserClient().v1["time-entries"][":id"].resume.$post({ param: { id: entry.id }, json: { today } }),
      "The timer could not be resumed. Try again.",
    );
  }

  function remove() {
    return send(
      () => browserClient().v1["time-entries"][":id"].$delete({ param: { id: entry.id } }),
      "The time entry could not be deleted. Try again.",
    );
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <span>
          {showsPerson && <span className="block font-medium">{entry.person.name}</span>}
          <span className="font-medium">{entry.project.name}</span>
          <span className="text-stone-500"> · {entry.project.client.name}</span>
          {entry.task && <span className="block text-stone-600">{entry.task.name}</span>}
          {entry.note && <span className="block text-stone-600">{entry.note}</span>}
          {source && <span className="block text-stone-500">{source}</span>}
        </span>
        <span className="flex items-baseline gap-3">
          <span className="text-stone-500">
            {entry.task && !entry.task.billable ? "Not billable" : entry.hourlyRate && `${formatMoney(entry.hourlyRate)} per hour`}
          </span>
          <span className="font-medium tabular-nums">
            {entry.durationMinutes !== null
              ? formatMinutes(entry.durationMinutes)
              : entry.minutesBeforeRun > 0
                ? `Running on top of ${formatMinutes(entry.minutesBeforeRun)}`
                : "Running"}
          </span>
        </span>
      </div>
      {problem.formError}
      {entry.invoicedElsewhere ? (
        <p className="text-stone-500">{formatInvoicedElsewhere(entry.invoicedElsewhere)}; it can no longer be changed or deleted.</p>
      ) : entry.onInvoice ? (
        <p className="text-stone-500">On an invoice; it can no longer be changed or deleted.</p>
      ) : editing && entry.durationMinutes !== null ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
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
                tasks={tasksToChooseFrom(entry, projects, projectId)}
                defaultValue={projectId === entry.project.id ? (entry.task?.id ?? "") : ""}
                {...problem.describedBy("taskId")}
                className={inputClass}
              />
            </label>
            {problem.fieldError("taskId")}
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Date
              <input
                name="date"
                type="date"
                defaultValue={entry.date}
                {...problem.describedBy("date")}
                className={inputClass}
              />
            </label>
            {problem.fieldError("date")}
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Duration
              <input
                name="duration"
                defaultValue={formatMinutes(entry.durationMinutes)}
                {...problem.describedBy("duration")}
                className={`${inputClass} w-20`}
              />
            </label>
            {problem.fieldError("duration")}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Note
              <input name="note" defaultValue={entry.note ?? ""} {...problem.describedBy("note")} className={inputClass} />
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
              setProjectId(entry.project.id);
              problem.clear();
            }}
            className={buttonClass}
          >
            Cancel
          </button>
        </form>
      ) : confirmingDelete ? (
        <div className="flex flex-col gap-2">
          <p className="text-stone-600">Delete this time entry?</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={remove}
              className="rounded-md bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              Yes, delete entry
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirmingDelete(false)} className={buttonClass}>
              Keep entry
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          {entry.durationMinutes !== null && (
            <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
              Edit
            </button>
          )}
          {ownEntry && entry.durationMinutes !== null && entry.durationMinutes < minutesInADay && entry.date === today && (
            <button type="button" disabled={submitting} onClick={resume} className={buttonClass}>
              Resume
            </button>
          )}
          <button type="button" onClick={() => setConfirmingDelete(true)} className={buttonClass}>
            Delete
          </button>
        </div>
      )}
    </li>
  );
}
