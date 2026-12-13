"use client";

import { minorUnitsFrom, type Currency } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";
import { invalidHourlyRate } from "@/lib/money";

const unexpectedFailure = "The project could not be added. Try again.";

const fieldNames = ["clientId", "name", "hourlyRate"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

interface Client {
  id: string;
  name: string;
  currency: Currency;
}

export function AddProjectForm({ clients }: { clients: Client[] }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [clientId, setClientId] = useState("");
  const currency = clients.find((client) => client.id === clientId)?.currency;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!currency) {
      problem.failField("clientId", "Choose a client.");
      return;
    }
    const amount = minorUnitsFrom(String(data.get("hourlyRate")), currency);
    if (amount === undefined) {
      problem.failField("hourlyRate", invalidHourlyRate(currency));
      return;
    }
    const json = {
      clientId: String(data.get("clientId")),
      name: String(data.get("name")),
      hourlyRate: { amount, currency },
      startsOn: localDateOf(new Date()),
    };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.projects.$post({ json });
      if (response.ok) {
        form.reset();
        setClientId("");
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
          <select
            name="clientId"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            {...problem.describedBy("clientId")}
            className={inputClass}
          >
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
          {currency ? `Hourly rate (${currency})` : "Hourly rate"}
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
