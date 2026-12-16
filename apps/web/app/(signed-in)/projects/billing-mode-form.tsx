"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The billing could not be changed. Try again.";

const fieldNames = ["billingMode"] as const;

type BillingMode = "project" | "person";

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1";

export function BillingModeForm({ project }: { project: { id: string; name: string; billingMode: BillingMode } }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const billingMode = String(new FormData(event.currentTarget).get("billingMode")) as BillingMode;
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects[":id"]["billing-mode"].$put({
        param: { id: project.id },
        json: { billingMode },
      });
      if (response.ok) {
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
    <form onSubmit={submit} className="flex flex-col gap-1">
      {problem.formError}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-stone-600">
          {project.name} bills
          <select name="billingMode" defaultValue={project.billingMode} {...problem.describedBy("billingMode")} className={inputClass}>
            <option value="project">at the project rate</option>
            <option value="person">by person, at their default rate</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Save billing
        </button>
      </div>
      {problem.fieldError("billingMode")}
    </form>
  );
}
