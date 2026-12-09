"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The task could not be changed. Try again.";

const fieldNames = ["name", "billable"] as const;

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

export function TaskItem({ task }: { task: { id: string; name: string; billable: boolean } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = { name: String(data.get("name")), billable: data.get("billable") === "on" };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.tasks[":id"].$patch({ param: { id: task.id }, json });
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

  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-medium">{task.name}</span>
        <span className="text-stone-500">{task.billable ? "Billable" : "Not billable"}</span>
      </div>
      {problem.formError}
      {editing ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <div className="flex flex-1 flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Name
              <input
                name="name"
                defaultValue={task.name}
                {...problem.describedBy("name")}
                className="rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700"
              />
            </label>
            {problem.fieldError("name")}
          </div>
          <label className="flex items-center gap-2 py-1 text-stone-600">
            <input name="billable" type="checkbox" defaultChecked={task.billable} />
            Billable
          </label>
          <button type="submit" disabled={submitting} className={buttonClass}>
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              problem.clear();
            }}
            className={buttonClass}
          >
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
            Edit
          </button>
        </div>
      )}
    </li>
  );
}
