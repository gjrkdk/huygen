"use client";

import { currencies, currencyFrom, formatLanguage, languageCodeFrom, languageCodes, type Currency, type LanguageCode } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { daysFrom, notADayCount } from "@/lib/days";
import { useFormProblem } from "@/lib/form-problem";
import { PeppolIdentifierFields, fixedPeppolIdentifierFrom, type PeppolIdentifier } from "@/lib/peppol-identifier-fields";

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
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  invoiceEmailAddress: string | null;
}

interface EInvoiceSettings {
  fixedPeppolIdentifier: PeppolIdentifier | null;
  derivedPeppolIdentifier: PeppolIdentifier | null;
  defaultLanguage: LanguageCode;
  defaultCurrency: Currency;
}

type Field = keyof Settings;

const fields: { name: Field; label: string; autoComplete?: string; required?: boolean; inputMode?: "numeric" }[] = [
  { name: "companyName", label: "Company name", autoComplete: "organization", required: true },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code, such as NL)", autoComplete: "country" },
  { name: "vatNumber", label: "VAT number" },
  { name: "taxName", label: "Tax name", required: true },
  { name: "defaultVatRate", label: "Default tax rate (%)", required: true },
  { name: "legalName", label: "Legal name" },
  { name: "companyRegistrationNumber", label: "Company registration number" },
  { name: "iban", label: "IBAN" },
  { name: "bic", label: "BIC" },
  { name: "paymentTermDays", label: "Payment term (days)", required: true, inputMode: "numeric" },
  { name: "contactName", label: "Contact name for e-invoices", autoComplete: "name" },
  { name: "contactPhone", label: "Contact phone for e-invoices", autoComplete: "tel" },
  { name: "contactEmail", label: "Contact email for e-invoices", autoComplete: "email" },
  { name: "invoiceEmailAddress", label: "Invoice email address (replies to emailed invoices go here)", autoComplete: "email", required: true },
];

const fieldNames = [...fields.map(({ name }) => name), "fixedPeppolIdentifier" as const, "defaultLanguage" as const, "defaultCurrency" as const];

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
    contactName: value("contactName"),
    contactPhone: value("contactPhone"),
    contactEmail: value("contactEmail"),
    invoiceEmailAddress: value("invoiceEmailAddress"),
    fixedPeppolIdentifier: fixedPeppolIdentifierFrom(data),
    defaultLanguage: languageCodeFrom(String(data.get("defaultLanguage"))),
    defaultCurrency: currencyFrom(String(data.get("defaultCurrency"))),
  };
}

export function SettingsForm({ settings }: { settings: Settings & EInvoiceSettings }) {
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
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Default invoice language
          <select
            name="defaultLanguage"
            defaultValue={settings.defaultLanguage}
            {...problem.describedBy("defaultLanguage")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          >
            {languageCodes.map((language) => (
              <option key={language} value={language}>
                {formatLanguage(language)}
              </option>
            ))}
          </select>
        </label>
        <p className="text-stone-600">A new client gets this language, except in France, where it gets French.</p>
        {problem.fieldError("defaultLanguage")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Default currency
          <select
            name="defaultCurrency"
            defaultValue={settings.defaultCurrency}
            {...problem.describedBy("defaultCurrency")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          >
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <p className="text-stone-600">A new client gets this currency; its invoices and rates are in it.</p>
        {problem.fieldError("defaultCurrency")}
      </div>
      <PeppolIdentifierFields
        fixed={settings.fixedPeppolIdentifier}
        derived={settings.derivedPeppolIdentifier}
        invalid={problem.describedBy("fixedPeppolIdentifier")}
        error={problem.fieldError("fixedPeppolIdentifier")}
      />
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
