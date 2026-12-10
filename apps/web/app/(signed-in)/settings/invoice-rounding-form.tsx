"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

interface InvoiceRounding {
  stepMinutes: number | null;
  direction: string;
}

const fieldNames = ["stepMinutes", "direction"] as const;

const unexpectedFailure = "The rounding could not be saved.";

const steps = [
  { value: "off", label: "Off" },
  { value: "6", label: "To 6 minutes" },
  { value: "15", label: "To 15 minutes" },
  { value: "30", label: "To 30 minutes" },
];

const directions = [
  { value: "up", label: "Up" },
  { value: "nearest", label: "To the nearest step" },
];

function inputFrom(data: FormData) {
  const step = String(data.get("stepMinutes"));
  return { stepMinutes: step === "off" ? null : Number(step), direction: String(data.get("direction")) };
}

export function InvoiceRoundingForm({ rounding }: { rounding: InvoiceRounding }) {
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
      const response = await browserClient().v1.workspace["invoice-rounding"].$put({
        json: inputFrom(new FormData(event.currentTarget)),
      });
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
    <form onSubmit={submit} noValidate aria-labelledby="invoice-rounding" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="invoice-rounding" className="text-lg font-semibold tracking-tight">
          Invoice rounding
        </h2>
        <p className="text-sm text-stone-600">
          Each time entry is rounded when it is put on a new draft. Drafts you made before keep their hours.
        </p>
      </div>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="stepMinutes" className="font-medium">
          Round time on invoices
        </label>
        <select
          id="stepMinutes"
          name="stepMinutes"
          defaultValue={rounding.stepMinutes === null ? "off" : String(rounding.stepMinutes)}
          {...problem.describedBy("stepMinutes")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
        >
          {steps.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {problem.fieldError("stepMinutes")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="direction" className="font-medium">
          Rounding direction
        </label>
        <select
          id="direction"
          name="direction"
          defaultValue={rounding.direction}
          {...problem.describedBy("direction")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
        >
          {directions.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {problem.fieldError("direction")}
      </div>
      <p role="status" className="text-sm text-stone-600">
        {saved && "Rounding saved."}
      </p>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Save rounding
      </button>
    </form>
  );
}
