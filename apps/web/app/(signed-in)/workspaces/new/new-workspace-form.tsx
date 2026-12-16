"use client";

import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["name"] as const;

const unexpectedFailure = "The workspace could not be created.";

export function NewWorkspaceForm() {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspaces.$post({ json: { name: String(new FormData(event.currentTarget).get("name")) } });
      if (response.ok) {
        window.location.assign("/settings");
        return;
      }
      await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={submit} noValidate aria-label="New workspace" className="flex flex-col gap-4">
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="workspace-name" className="font-medium">
          Company name
        </label>
        <input
          id="workspace-name"
          name="name"
          maxLength={200}
          autoComplete="organization"
          {...problem.describedBy("name")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
        />
        {problem.fieldError("name")}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Create workspace
      </button>
    </form>
  );
}
