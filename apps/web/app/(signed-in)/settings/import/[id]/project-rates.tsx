"use client";

import { decimalOfMinorUnits, minorUnitsFrom, type Currency } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { invalidHourlyRate } from "@/lib/money";

interface ProjectRate {
  project: string;
  projectName: string;
  clientName: string;
  currency: Currency;
  hourlyRate: { amount: number; currency: Currency } | null;
}

const fieldNames = ["projectRates"] as const;

const unexpectedFailure = "The rates could not be saved.";

export function ProjectRates({ id, projectRates }: { id: string; projectRates: ProjectRate[] }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const rates = [];
    for (const [index, { project, currency }] of projectRates.entries()) {
      const typed = String(data.get(`rate-${index}`) ?? "").trim();
      const amount = typed === "" ? null : minorUnitsFrom(typed, currency);
      if (amount === undefined || (amount !== null && amount < 0)) {
        problem.failField("projectRates", invalidHourlyRate(currency));
        return;
      }
      rates.push({ project, hourlyRate: amount === null ? null : { amount, currency } });
    }
    setSaving(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].$patch({ param: { id }, json: { projectRates: rates } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate aria-labelledby="project-rates" className="flex flex-col gap-3 text-sm">
      <h2 id="project-rates" className="text-lg font-semibold tracking-tight">
        Hourly rates
      </h2>
      <p className="text-stone-600">
        The file has no rate for these projects. Enter the hourly rate their billable time comes over at; without one it comes
        over at rate 0.
      </p>
      {problem.formError}
      {projectRates.map(({ project, projectName, clientName, currency, hourlyRate }, index) => (
        <div key={project} className="flex flex-col gap-1">
          <label htmlFor={`rate-${index}`}>
            {projectName} <span className="text-stone-500">· {clientName}</span> ({currency})
          </label>
          <input
            id={`rate-${index}`}
            name={`rate-${index}`}
            inputMode="decimal"
            defaultValue={hourlyRate ? decimalOfMinorUnits(hourlyRate.amount, hourlyRate.currency) : ""}
            {...problem.describedBy("projectRates")}
            className="w-32 rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
          />
        </div>
      ))}
      {problem.fieldError("projectRates")}
      <button
        type="submit"
        disabled={saving}
        className="self-start rounded-md border border-stone-300 px-3 py-2 font-medium hover:bg-stone-100 disabled:opacity-60"
      >
        Use these rates
      </button>
    </form>
  );
}
