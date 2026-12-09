"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";
import { centsFromEuros, invalidEuros } from "@/lib/money";

const unexpectedFailure = "The project could not be added. Try again.";

const fieldNames = ["clientId", "name", "hourlyRate"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function AddProjectForm({ clients }: { clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = centsFromEuros(String(data.get("hourlyRate")));
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidEuros);
      return;
    }
    const json = {
      clientId: String(data.get("clientId")),
      name: String(data.get("name")),
      hourlyRate: { amount, currency: "EUR" as const },
      startsOn: localDateOf(new Date()),
    };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects.$post({ json });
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
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold tracking-tight">Add a project</h2>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Client
          <select name="clientId" defaultValue="" {...problem.describedBy("clientId")} className={inputClass}>
            <option value="">Choose a client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </label>
        {problem.fieldError("clientId")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Name
          <input name="name" {...problem.describedBy("name")} className={inputClass} />
        </label>
        {problem.fieldError("name")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Hourly rate (EUR)
          <input
            name="hourlyRate"
            inputMode="decimal"
            placeholder="95.50"
            {...problem.describedBy("hourlyRate")}
            className={inputClass}
          />
        </label>
        {problem.fieldError("hourlyRate")}
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Add project
      </button>
    </form>
  );
}
