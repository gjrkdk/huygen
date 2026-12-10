"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { daysFrom, notADayCount } from "@/lib/days";
import { useFormProblem } from "@/lib/form-problem";
import { vatWarningMessages, type VatCheck, type VatWarning } from "./vat-check-panel";

export interface Client {
  id: string;
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  vatNumber: string | null;
  paymentTermDays: number | null;
  vatCheck: VatCheck | null;
}

const fields = [
  { name: "name", label: "Name", autoComplete: "organization" },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code)", autoComplete: "country" },
  { name: "vatNumber", label: "VAT number (optional)", autoComplete: "off" },
  { name: "paymentTermDays", label: "Payment term in days (optional)", autoComplete: "off", inputMode: "numeric" },
] as const;

const fieldNames = fields.map(({ name }) => name);

function detailsFrom(data: FormData) {
  const value = (name: (typeof fieldNames)[number]) => String(data.get(name) ?? "").trim();
  const paymentTermDays = daysFrom(value("paymentTermDays"));
  if (paymentTermDays === undefined) return undefined;
  return {
    name: value("name"),
    street: value("street"),
    postalCode: value("postalCode"),
    city: value("city"),
    country: value("country").toUpperCase(),
    vatNumber: value("vatNumber") || null,
    paymentTermDays,
  };
}

export function ClientForm({ client }: { client?: Client }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [warning, setWarning] = useState<VatWarning | null>(null);
  const action = client ? "Save client" : "Add client";
  const unexpectedFailure = client ? "The client could not be saved. Try again." : "The client could not be added. Try again.";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const json = detailsFrom(new FormData(form));
    if (!json) return problem.failField("paymentTermDays", notADayCount);
    setSubmitting(true);
    problem.clear();
    setWarning(null);
    try {
      const response = client
        ? await browserClient().v1.clients[":id"].$put({ param: { id: client.id }, json })
        : await browserClient().v1.clients.$post({ json });
      if (response.ok) {
        setWarning((await response.json()).vatWarning);
        if (!client) form.reset();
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
      {!client && <h2 className="text-lg font-semibold tracking-tight">Add a client</h2>}
      {problem.formError}
      {warning && (
        <p role="alert" className="text-sm text-amber-800">
          {vatWarningMessages[warning]}
        </p>
      )}
      {fields.map(({ name, label, autoComplete, ...field }) => (
        <div key={name} className="flex flex-col gap-1 text-sm">
          <label className="flex flex-col gap-1 font-medium">
            {label}
            <input
              name={name}
              autoComplete={autoComplete}
              defaultValue={client?.[name] ?? ""}
              inputMode={"inputMode" in field ? field.inputMode : undefined}
              {...problem.describedBy(name)}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
            />
          </label>
          {problem.fieldError(name)}
        </div>
      ))}
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        {action}
      </button>
    </form>
  );
}
