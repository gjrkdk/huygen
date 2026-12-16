"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["name", "billable"] as const;

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

interface Task {
  id: string;
  name: string;
  billable: boolean;
  archived: boolean;
}

export function TaskItem({ task, manages }: { task: Task; manages: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const param = { id: task.id };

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
        setConfirmingDelete(false);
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
    const json = { name: String(data.get("name")), billable: data.get("billable") === "on" };
    return send(
      () => browserClient().v1.tasks[":id"].$patch({ param, json }),
      "The task could not be changed. Try again.",
    );
  }

  function toggleArchived() {
    const tasks = browserClient().v1.tasks[":id"];
    return task.archived
      ? send(() => tasks.unarchive.$post({ param }), "The task could not be unarchived. Try again.")
      : send(() => tasks.archive.$post({ param }), "The task could not be archived. Try again.");
  }

  function remove() {
    return send(() => browserClient().v1.tasks[":id"].$delete({ param }), "The task could not be deleted. Try again.");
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
      ) : confirmingDelete ? (
        <div className="flex flex-col gap-2">
          <p className="text-stone-600">Delete this task?</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={remove}
              className="rounded-md bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              Yes, delete task
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirmingDelete(false)} className={buttonClass}>
              Keep task
            </button>
          </div>
        </div>
      ) : manages ? (
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(true)} className={buttonClass}>
            Edit
          </button>
          <button type="button" disabled={submitting} onClick={toggleArchived} className={buttonClass}>
            {task.archived ? "Unarchive" : "Archive"}
          </button>
          <button
            type="button"
            onClick={() => {
              problem.clear();
              setConfirmingDelete(true);
            }}
            className={buttonClass}
          >
            Delete
          </button>
        </div>
      ) : null}
    </li>
  );
}
