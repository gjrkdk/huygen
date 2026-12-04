"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";

interface Settings {
  companyName: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  vatNumber: string | null;
  defaultVatRate: string;
}

type Field = keyof Settings;

const fields: { name: Field; label: string; autoComplete?: string; required?: boolean }[] = [
  { name: "companyName", label: "Company name", autoComplete: "organization", required: true },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code, such as NL)", autoComplete: "country", required: true },
  { name: "vatNumber", label: "VAT number" },
  { name: "defaultVatRate", label: "Default VAT rate (%)", required: true },
];

function inputFrom(data: FormData) {
  const value = (name: Field) => String(data.get(name) ?? "").trim();
  return {
    companyName: value("companyName"),
    street: value("street"),
    postalCode: value("postalCode"),
    city: value("city"),
    country: value("country").toUpperCase(),
    vatNumber: value("vatNumber"),
    defaultVatRate: value("defaultVatRate").replace(",", "."),
  };
}

export function SettingsForm({ settings }: { settings: Settings }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [message, setMessage] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage(undefined);
    const response = await browserClient().v1.workspace.settings.$put({
      json: inputFrom(new FormData(event.currentTarget)),
    });
    setSubmitting(false);
    if (response.ok) {
      setErrors({});
      setMessage("Settings saved.");
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string; fields?: Partial<Record<Field, string>> };
    setErrors(body.fields ?? {});
    if (!body.fields) setMessage(body.error ?? "The settings could not be saved.");
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {fields.map(({ name, label, autoComplete, required }) => (
        <div key={name} className="flex flex-col gap-1 text-sm">
          <label htmlFor={name} className="font-medium">
            {label}
          </label>
          <input
            id={name}
            name={name}
            defaultValue={settings[name] ?? ""}
            autoComplete={autoComplete}
            required={required}
            aria-invalid={errors[name] ? true : undefined}
            aria-describedby={errors[name] ? `${name}-error` : undefined}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
          />
          {errors[name] && (
            <p id={`${name}-error`} className="text-red-700">
              {errors[name]}
            </p>
          )}
        </div>
      ))}
      <p role="status" className="text-sm text-stone-600">
        {message}
      </p>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Save
      </button>
    </form>
  );
}
