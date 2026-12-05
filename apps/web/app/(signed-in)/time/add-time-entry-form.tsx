"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { problemMessage } from "@/lib/problem";

const unexpectedFailure = "The time entry could not be added. Try again.";

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal";

export function AddTimeEntryForm({ today, projects }: { today: string; projects: { id: string; label: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const json = {
      projectId: String(data.get("projectId")),
      date: String(data.get("date")),
      duration: String(data.get("duration")),
      note: String(data.get("note")),
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const response = await browserClient().v1["time-entries"].$post({ json });
      if (response.ok) {
        form.reset();
        router.refresh();
      } else {
        setError(await problemMessage(response, unexpectedFailure));
      }
    } catch {
      setError(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} aria-labelledby="add-time-entry" className="flex flex-col gap-4">
      <h2 id="add-time-entry" className="text-lg font-semibold tracking-tight">
        Add a time entry
      </h2>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Project
        <select name="projectId" defaultValue={projects[0]?.id ?? ""} className={inputClass}>
          {projects.length === 0 && <option value="">Add a project first</option>}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-4">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Date
          <input name="date" type="date" defaultValue={today} className={inputClass} />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          Duration
          <input name="duration" placeholder="1:30 or 1.5" className={inputClass} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Note
        <input name="note" className={inputClass} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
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
