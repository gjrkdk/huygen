"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { formatMinutes } from "@/lib/duration";
import { formatMoney } from "@/lib/money";
import { problemMessage } from "@/lib/problem";

interface Entry {
  id: string;
  date: string;
  durationMinutes: number;
  note: string | null;
  project: { name: string; client: { name: string } };
  hourlyRate: { amount: number; currency: string };
}

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1";
const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

export function TimeEntryItem({ entry }: { entry: Entry }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function send(request: () => Promise<Response>, unexpectedFailure: string) {
    setSubmitting(true);
    setError(undefined);
    try {
      const response = await request();
      if (response.ok) {
        setEditing(false);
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

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = { date: String(data.get("date")), duration: String(data.get("duration")), note: String(data.get("note")) };
    return send(
      () => browserClient().v1["time-entries"][":id"].$put({ param: { id: entry.id }, json }),
      "The time entry could not be changed. Try again.",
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
          <span className="font-medium">{entry.project.name}</span>
          <span className="text-stone-500"> · {entry.project.client.name}</span>
          {entry.note && <span className="block text-stone-600">{entry.note}</span>}
        </span>
        <span className="flex items-baseline gap-3">
          <span className="text-stone-500">{formatMoney(entry.hourlyRate)} per hour</span>
          <span className="font-medium tabular-nums">{formatMinutes(entry.durationMinutes)}</span>
        </span>
      </div>
      {editing ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-stone-600">
            Date
            <input name="date" type="date" defaultValue={entry.date} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-stone-600">
            Duration
            <input name="duration" defaultValue={formatMinutes(entry.durationMinutes)} className={`${inputClass} w-20`} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-stone-600">
            Note
            <input name="note" defaultValue={entry.note ?? ""} className={inputClass} />
          </label>
          <button type="submit" disabled={submitting} className={buttonClass}>
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className={buttonClass}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
            Edit
          </button>
          <button type="button" disabled={submitting} onClick={remove} className={buttonClass}>
            Delete
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}
