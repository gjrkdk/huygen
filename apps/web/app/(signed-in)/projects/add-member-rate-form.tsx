"use client";

import { decimalOfMinorUnits, minorUnitsFrom, type Currency } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { useLocalToday } from "@/lib/local-date";
import { invalidHourlyRate } from "@/lib/money";

const unexpectedFailure = "The rate of this person could not be added. Try again.";

const fieldNames = ["hourlyRate", "startsOn", "billingMode"] as const;

interface Project {
  id: string;
  name: string;
  hourlyRate: { amount: number; currency: Currency };
}

interface Person {
  id: string;
  name: string;
}

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";

export function AddMemberRateForm({ project, people }: { project: Project; people: Person[] }) {
  const today = useLocalToday();
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const { currency } = project.hourlyRate;
    const amount = minorUnitsFrom(String(data.get("hourlyRate")), currency);
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidHourlyRate(currency));
      return;
    }
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects[":id"].members[":userId"].rates.$post({
        param: { id: project.id, userId: String(data.get("userId")) },
        json: { hourlyRate: { amount, currency }, startsOn: String(data.get("startsOn")) },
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
          Rate on {project.name} for
          <select name="userId" defaultValue={people[0]!.id} className={inputClass}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-stone-600">
          <span>
            <span className="sr-only">Rate of the person on {project.name} </span>({project.hourlyRate.currency})
          </span>
          <input
            name="hourlyRate"
            inputMode="decimal"
            defaultValue={decimalOfMinorUnits(project.hourlyRate.amount, project.hourlyRate.currency)}
            {...problem.describedBy("hourlyRate")}
            className={`w-24 ${inputClass}`}
          />
        </label>
        <label className="flex items-center gap-2 text-stone-600">
          <span>
            <span className="sr-only">Rate of the person on {project.name} </span>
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
          Add person rate
        </button>
      </div>
      {problem.fieldError("hourlyRate")}
      {problem.fieldError("startsOn")}
      {problem.fieldError("billingMode")}
    </form>
  );
}
