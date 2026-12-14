"use client";

import {
  currencies,
  currencyFrom,
  formatLanguage,
  formatTaxTreatment,
  languageCodeFrom,
  languageCodes,
  type Currency,
  type LanguageCode,
} from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { daysFrom, notADayCount } from "@/lib/days";
import { useFormProblem } from "@/lib/form-problem";
import { PeppolIdentifierFields, fixedPeppolIdentifierFrom, type PeppolIdentifier } from "@/lib/peppol-identifier-fields";
import { currencyChangeSentence } from "./client-notices";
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
  fixedTaxTreatment: TaxTreatment | null;
  suggestedTaxTreatment: TaxTreatment;
  fixedPeppolIdentifier: PeppolIdentifier | null;
  derivedPeppolIdentifier: PeppolIdentifier | null;
  buyerReference: string | null;
  language: LanguageCode;
  currency: Currency;
  invoiceEmailAddresses: string[];
  attachEInvoice: boolean;
}

type TaxTreatment = { kind: "standard" | "reverse_charge" | "outside_scope" } | { kind: "exempt"; reason: string };

const fixedTaxTreatments = ["standard", "reverse_charge", "outside_scope", "exempt"] as const;

const fields = [
  { name: "name", label: "Name", autoComplete: "organization" },
  { name: "street", label: "Street", autoComplete: "street-address" },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "country", label: "Country (ISO code)", autoComplete: "country" },
  { name: "vatNumber", label: "VAT number (optional)", autoComplete: "off" },
  { name: "paymentTermDays", label: "Payment term in days (optional)", autoComplete: "off", inputMode: "numeric" },
  { name: "buyerReference", label: "Buyer reference for e-invoices (optional)", autoComplete: "off" },
] as const;

const fieldNames = [
  ...fields.map(({ name }) => name),
  "fixedTaxTreatment",
  "fixedPeppolIdentifier",
  "language",
  "currency",
  "invoiceEmailAddresses",
] as const;

function addressesFrom(text: string) {
  return text.split(/[\s,;]+/).filter((address) => address !== "");
}

function fixedTaxTreatmentFrom(kind: string, reason: string): TaxTreatment | null {
  if (kind === "exempt") return { kind, reason };
  if (kind === "standard" || kind === "reverse_charge" || kind === "outside_scope") return { kind };
  return null;
}

type ClientDetails = NonNullable<ReturnType<typeof detailsFrom>>;

function detailsFrom(data: FormData) {
  const value = (name: (typeof fieldNames)[number] | "exemptionReason") => String(data.get(name) ?? "").trim();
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
    fixedTaxTreatment: fixedTaxTreatmentFrom(value("fixedTaxTreatment"), value("exemptionReason")),
    buyerReference: value("buyerReference") || null,
    fixedPeppolIdentifier: fixedPeppolIdentifierFrom(data),
    language: languageCodeFrom(value("language")),
    currency: currencyFrom(value("currency")),
    invoiceEmailAddresses: addressesFrom(value("invoiceEmailAddresses")),
    attachEInvoice: data.get("attachEInvoice") === "on",
  };
}

export function ClientForm({ client }: { client?: Client }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [warning, setWarning] = useState<VatWarning | null>(null);
  const [treatmentKind, setTreatmentKind] = useState<string>(client?.fixedTaxTreatment?.kind ?? "");
  const [currencyChange, setCurrencyChange] = useState<string | null>(null);
  const action = client ? "Save client" : "Add client";
  const unexpectedFailure = client ? "The client could not be saved. Try again." : "The client could not be added. Try again.";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await saveFormData(event.currentTarget, { currencyChangeConfirmed: false });
  }

  async function saveFormData(form: HTMLFormElement, { currencyChangeConfirmed }: { currencyChangeConfirmed: boolean }) {
    const json = detailsFrom(new FormData(form));
    if (!json) return problem.failField("paymentTermDays", notADayCount);
    if (!currencyChangeConfirmed && client && json.currency && json.currency !== client.currency) {
      return confirmCurrencyChange(client, json.currency);
    }
    await save(form, json);
  }

  async function confirmCurrencyChange(existing: Client, currency: Currency) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.clients[":id"]["currency-change"].$get({ param: { id: existing.id } });
      if (!response.ok) return await problem.report(response, unexpectedFailure);
      const preview = await response.json();
      if (preview.problem) return problem.failField("currency", preview.problem);
      setCurrencyChange(currencyChangeSentence(existing.currency, currency, preview));
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  async function save(form: HTMLFormElement, json: ClientDetails) {
    setSubmitting(true);
    problem.clear();
    setWarning(null);
    setCurrencyChange(null);
    try {
      const response = client
        ? await browserClient().v1.clients[":id"].$put({ param: { id: client.id }, json })
        : await browserClient().v1.clients.$post({ json });
      if (response.ok) {
        setWarning((await response.json()).vatWarning);
        if (!client) {
          form.reset();
          setTreatmentKind("");
        }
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
      <label className="flex flex-col gap-1 text-sm font-medium">
        Tax treatment
        <select
          name="fixedTaxTreatment"
          value={treatmentKind}
          onChange={(event) => setTreatmentKind(event.target.value)}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal"
        >
          <option value="">
            {client ? `Suggested (${formatTaxTreatment(client.suggestedTaxTreatment)})` : "Suggested"}
          </option>
          {fixedTaxTreatments.map((kind) => (
            <option key={kind} value={kind}>
              {formatTaxTreatment({ kind })}
            </option>
          ))}
        </select>
      </label>
      {treatmentKind === "exempt" && (
        <div className="flex flex-col gap-1 text-sm">
          <label className="flex flex-col gap-1 font-medium">
            Exemption reason
            <input
              name="exemptionReason"
              required
              defaultValue={client?.fixedTaxTreatment?.kind === "exempt" ? client.fixedTaxTreatment.reason : ""}
              {...problem.describedBy("fixedTaxTreatment")}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
            />
          </label>
          <p className="text-stone-600">On the invoice after &quot;Exempt from VAT: &quot; or its wording in the client&apos;s language.</p>
          {problem.fieldError("fixedTaxTreatment")}
        </div>
      )}
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Invoice language
          <select
            name="language"
            defaultValue={client?.language ?? ""}
            {...problem.describedBy("language")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          >
            {!client && <option value="">Workspace default</option>}
            {languageCodes.map((language) => (
              <option key={language} value={language}>
                {formatLanguage(language)}
              </option>
            ))}
          </select>
        </label>
        {problem.fieldError("language")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Currency
          <select
            name="currency"
            defaultValue={client?.currency ?? ""}
            onChange={() => setCurrencyChange(null)}
            {...problem.describedBy("currency")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          >
            {!client && <option value="">Workspace default</option>}
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <p className="text-stone-600">
          {client
            ? "Its invoices and the rates of its projects are in this currency. It can change until the client has a finalised invoice or credit note."
            : "Its invoices and the rates of its projects are in this currency."}
        </p>
        {problem.fieldError("currency")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label className="flex flex-col gap-1 font-medium">
          Invoice email addresses (optional)
          <textarea
            name="invoiceEmailAddresses"
            rows={2}
            autoComplete="off"
            defaultValue={client?.invoiceEmailAddresses.join("\n") ?? ""}
            {...problem.describedBy("invoiceEmailAddresses")}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
          />
        </label>
        <p className="text-stone-600">One per line, or separated by commas. Its invoices are emailed to these addresses.</p>
        {problem.fieldError("invoiceEmailAddresses")}
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="attachEInvoice" defaultChecked={client?.attachEInvoice ?? false} />
        Attach the e-invoice to emails
      </label>
      <PeppolIdentifierFields
        fixed={client?.fixedPeppolIdentifier}
        derived={client ? client.derivedPeppolIdentifier : "derived when saved"}
        invalid={problem.describedBy("fixedPeppolIdentifier")}
        error={problem.fieldError("fixedPeppolIdentifier")}
      />
      {currencyChange ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-stone-600">{currencyChange}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={(event) => saveFormData(event.currentTarget.form!, { currencyChangeConfirmed: true })}
              className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
            >
              Yes, change currency and save
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setCurrencyChange(null)}
              className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60"
            >
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {action}
        </button>
      )}
    </form>
  );
}
