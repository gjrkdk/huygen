"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["name"] as const;

const unexpectedFailure = "Your name could not be saved.";

export function ProfileForm({ name }: { name: string }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile.$put({ json: { name: String(new FormData(event.currentTarget).get("name")) } });
      if (response.ok) {
        setSaved(true);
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
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="name" className="font-medium">
          Name
        </label>
        <input
          id="name"
          name="name"
          defaultValue={name}
          maxLength={100}
          autoComplete="name"
          {...problem.describedBy("name")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
        />
        {problem.fieldError("name")}
      </div>
      {saved && (
        <p role="status" className="text-sm text-stone-600">
          Saved.
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Save
      </button>
    </form>
  );
}
