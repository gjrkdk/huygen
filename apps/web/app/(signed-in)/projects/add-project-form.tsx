"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { centsFromEuros, invalidEuros } from "@/lib/money";
import { problemMessage } from "@/lib/problem";

const unexpectedFailure = "The project could not be added. Try again.";

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal";

export function AddProjectForm({ clients }: { clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = centsFromEuros(String(data.get("hourlyRate")));
    if (amount === undefined) {
      setError(invalidEuros);
      return;
    }
    const json = {
      clientId: String(data.get("clientId")),
      name: String(data.get("name")),
      hourlyRate: { amount, currency: "EUR" as const },
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const response = await browserClient().v1.projects.$post({ json });
      if (response.ok) {
        form.reset();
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
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold tracking-tight">Add a project</h2>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Client
        <select name="clientId" defaultValue="" className={inputClass}>
          <option value="">Choose a client</option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Name
        <input name="name" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Hourly rate (EUR)
        <input name="hourlyRate" inputMode="decimal" placeholder="95.50" className={inputClass} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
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
