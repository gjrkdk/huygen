"use client";

import { minorUnitsFrom, type Currency } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { useLocalToday } from "@/lib/local-date";
import { invalidHourlyRate } from "@/lib/money";

const unexpectedFailure = "The default rate could not be set. Try again.";

const fieldNames = ["hourlyRate", "startsOn"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";

export function DefaultRateForm({ member, currency }: { member: { userId: string; name: string }; currency: Currency }) {
  const today = useLocalToday();
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = minorUnitsFrom(String(data.get("hourlyRate")), currency);
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidHourlyRate(currency));
      return;
    }
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.team.members[":userId"].rates.$post({
        param: { userId: member.userId },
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
          Default rate for {member.name} ({currency})
          <input name="hourlyRate" inputMode="decimal" {...problem.describedBy("hourlyRate")} className={`w-24 ${inputClass}`} />
        </label>
        <label className="flex items-center gap-2 text-stone-600">
          <span>
            <span className="sr-only">Default rate for {member.name} </span>
            starts on
          </span>
          <input key={today} name="startsOn" type="date" defaultValue={today} {...problem.describedBy("startsOn")} className={inputClass} />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Set default rate
        </button>
      </div>
      {problem.fieldError("hourlyRate")}
      {problem.fieldError("startsOn")}
    </form>
  );
}
