"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { centsFromEuros, eurosFromCents, invalidEuros } from "@/lib/money";
import { problemMessage } from "@/lib/problem";

const unexpectedFailure = "The hourly rate could not be changed. Try again.";

export function ChangeRateForm({ project }: { project: { id: string; name: string; hourlyRate: { amount: number } } }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = centsFromEuros(String(new FormData(event.currentTarget).get("hourlyRate")));
    if (amount === undefined) {
      setError(invalidEuros);
      return;
    }
    setSubmitting(true);
    setError(undefined);
    try {
      const response = await browserClient().v1.projects[":id"].$patch({
        param: { id: project.id },
        json: { hourlyRate: { amount, currency: "EUR" } },
      });
      if (response.ok) {
        router.refresh();
      } else {
        setError(await problemMessage(response, unexpectedFailure));
      }
    } catch {
      setError(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-stone-600">
          New hourly rate for {project.name} (EUR)
          <input
            name="hourlyRate"
            inputMode="decimal"
            defaultValue={eurosFromCents(project.hourlyRate.amount)}
            className="w-24 rounded-md border border-stone-300 bg-white px-2 py-1"
          />
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Change rate
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
