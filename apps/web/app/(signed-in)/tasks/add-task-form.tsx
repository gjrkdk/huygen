"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The task could not be added. Try again.";

const fieldNames = ["name", "billable"] as const;

export function AddTaskForm() {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const json = { name: String(data.get("name")), billable: data.get("billable") === "on" };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.tasks.$post({ json });
      if (response.ok) {
        form.reset();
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
    <form onSubmit={submit} aria-labelledby="add-task" className="flex flex-col gap-4">
      <h2 id="add-task" className="text-lg font-semibold tracking-tight">
        Add a task
      </h2>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Name
          <input
            name="name"
            placeholder="Development"
            {...problem.describedBy("name")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          />
        </label>
        {problem.fieldError("name")}
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input name="billable" type="checkbox" defaultChecked />
        Billable
      </label>
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Add task
      </button>
    </form>
  );
}
