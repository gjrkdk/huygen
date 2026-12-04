"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";

const fields = [
  { name: "name", label: "Name", autoComplete: "organization" },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code)", autoComplete: "country" },
] as const;

const unexpectedFailure = "The client could not be added. Try again.";

export function AddClientForm() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const json = {
      name: String(data.get("name")),
      street: String(data.get("street")),
      postalCode: String(data.get("postalCode")),
      city: String(data.get("city")),
      country: String(data.get("country")).trim().toUpperCase(),
    };
    setSubmitting(true);
    setError(undefined);
    try {
      const response = await browserClient().v1.clients.$post({ json });
      if (response.ok) {
        form.reset();
        router.refresh();
      } else {
        const body = (await response.json().catch(() => ({}))) as { error?: unknown };
        setError(typeof body.error === "string" ? body.error : unexpectedFailure);
      }
    } catch {
      setError(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold tracking-tight">Add a client</h2>
      {fields.map(({ name, label, autoComplete }) => (
        <label key={name} className="flex flex-col gap-1 text-sm font-medium">
          {label}
          <input
            name={name}
            autoComplete={autoComplete}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal"
          />
        </label>
      ))}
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
        Add client
      </button>
    </form>
  );
}
