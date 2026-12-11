"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { daysFrom, notADayCount } from "@/lib/days";
import { useFormProblem } from "@/lib/form-problem";

interface Settings {
  companyName: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  vatNumber: string | null;
  defaultVatRate: string;
  taxName: string;
  legalName: string | null;
  companyRegistrationNumber: string | null;
  iban: string | null;
  bic: string | null;
  paymentTermDays: number;
}

type Field = keyof Settings;

const fields: { name: Field; label: string; autoComplete?: string; required?: boolean; inputMode?: "numeric" }[] = [
  { name: "companyName", label: "Company name", autoComplete: "organization", required: true },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code, such as NL)", autoComplete: "country", required: true },
  { name: "vatNumber", label: "VAT number" },
  { name: "taxName", label: "Tax name", required: true },
  { name: "defaultVatRate", label: "Default tax rate (%)", required: true },
  { name: "legalName", label: "Legal name" },
  { name: "companyRegistrationNumber", label: "Company registration number" },
  { name: "iban", label: "IBAN" },
  { name: "bic", label: "BIC" },
  { name: "paymentTermDays", label: "Payment term (days)", required: true, inputMode: "numeric" },
];

const fieldNames = fields.map(({ name }) => name);

const unexpectedFailure = "The settings could not be saved.";

function inputFrom(data: FormData) {
  const value = (name: Field) => String(data.get(name) ?? "").trim();
  const paymentTermDays = daysFrom(value("paymentTermDays"));
  if (paymentTermDays === null || paymentTermDays === undefined) return undefined;
  return {
    companyName: value("companyName"),
    street: value("street"),
    postalCode: value("postalCode"),
    city: value("city"),
    country: value("country"),
    vatNumber: value("vatNumber"),
    defaultVatRate: value("defaultVatRate").replace(",", "."),
    taxName: value("taxName"),
    legalName: value("legalName"),
    companyRegistrationNumber: value("companyRegistrationNumber"),
    iban: value("iban"),
    bic: value("bic"),
    paymentTermDays,
  };
}

export function SettingsForm({ settings }: { settings: Settings }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const json = inputFrom(new FormData(event.currentTarget));
    if (!json) return problem.failField("paymentTermDays", notADayCount);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspace.settings.$put({ json });
      if (response.ok) {
        setSaved(true);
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
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {problem.formError}
      {fields.map(({ name, label, autoComplete, required, inputMode }) => (
        <div key={name} className="flex flex-col gap-1 text-sm">
          <label htmlFor={name} className="font-medium">
            {label}
          </label>
          <input
            id={name}
            name={name}
            defaultValue={settings[name] ?? ""}
            inputMode={inputMode}
            autoComplete={autoComplete}
            required={required}
            {...problem.describedBy(name)}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
          />
          {problem.fieldError(name)}
        </div>
      ))}
      <p role="status" className="text-sm text-stone-600">
        {saved && "Settings saved."}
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
