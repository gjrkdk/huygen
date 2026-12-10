"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";

const unexpectedFailure = "The draft invoice could not be created. Try again.";

const fieldNames = ["clientId", "from", "to"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

export function CreateDraftInvoiceForm({
  clients,
  period,
}: {
  clients: { id: string; name: string }[];
  period: { from: string; to: string };
}) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const json = { clientId: String(data.get("clientId")), from: String(data.get("from")), to: String(data.get("to")) };
    setSubmitting(true);
    problem.clear();
    try {
      const today = localDateOf(new Date());
      const response = await browserClient().v1.invoices.$post({ query: { today }, json });
      if (response.status === 201) {
        const draft = await response.json();
        router.push(`/invoices/${draft.id}?today=${today}`);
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
    <form onSubmit={submit} aria-labelledby="create-draft-invoice" className="flex flex-col gap-4">
      <h2 id="create-draft-invoice" className="text-lg font-semibold tracking-tight">
        Create a draft invoice
      </h2>
      <p className="text-sm text-stone-600">
        Every time entry of the client in the period that is not on an invoice yet goes on the draft. Those entries can
        no longer be changed.
      </p>
      {problem.formError}
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-sm font-medium">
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
      <div className="flex gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            From
            <input name="from" type="date" defaultValue={period.from} {...problem.describedBy("from")} className={inputClass} />
          </label>
          {problem.fieldError("from")}
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            To
            <input name="to" type="date" defaultValue={period.to} {...problem.describedBy("to")} className={inputClass} />
          </label>
          {problem.fieldError("to")}
        </div>
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Create draft
      </button>
    </form>
  );
}
