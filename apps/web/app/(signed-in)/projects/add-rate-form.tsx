"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { useLocalToday } from "@/lib/local-date";
import { centsFromEuros, eurosFromCents, invalidEuros } from "@/lib/money";

const unexpectedFailure = "The hourly rate could not be added. Try again.";

const fieldNames = ["hourlyRate", "startsOn"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";

export function AddRateForm({ project }: { project: { id: string; name: string; hourlyRate: { amount: number } } }) {
  const today = useLocalToday();
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = centsFromEuros(String(data.get("hourlyRate")));
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidEuros);
      return;
    }
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects[":id"].rates.$post({
        param: { id: project.id },
        json: { hourlyRate: { amount, currency: "EUR" }, startsOn: String(data.get("startsOn")) },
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
          New hourly rate for {project.name} (EUR)
          <input
            name="hourlyRate"
            inputMode="decimal"
            defaultValue={eurosFromCents(project.hourlyRate.amount)}
            {...problem.describedBy("hourlyRate")}
            className={`w-24 ${inputClass}`}
          />
        </label>
        <label className="flex items-center gap-2 text-stone-600">
          <span>
            <span className="sr-only">New rate for {project.name} </span>
            starts on
          </span>
          <input
            key={today}
            name="startsOn"
            type="date"
            defaultValue={today}
            {...problem.describedBy("startsOn")}
            className={inputClass}
          />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Add rate
        </button>
      </div>
      {problem.fieldError("hourlyRate")}
      {problem.fieldError("startsOn")}
    </form>
  );
}
