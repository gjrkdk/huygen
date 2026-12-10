"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";

interface InvoiceNumbering {
  prefix: string | null;
  nextNumber: number;
  nextInvoiceNumber: string;
}

type Scheme = "year" | "prefix";

const fieldNames = ["prefix", "nextNumber"] as const;

const unexpectedFailure = "The numbering could not be saved.";

const schemes: { value: Scheme; label: string }[] = [
  { value: "year", label: "A series per year, such as 2026-0001" },
  { value: "prefix", label: "One series with a prefix of your own" },
];

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700";

function inputFrom(data: FormData) {
  const nextNumber = String(data.get("nextNumber") ?? "").trim();
  return {
    prefix: data.get("scheme") === "prefix" ? String(data.get("prefix") ?? "").trim() : null,
    ...(nextNumber === "" ? {} : { nextNumber: Number(nextNumber) }),
  };
}

export function InvoiceNumberingForm({ numbering }: { numbering: InvoiceNumbering }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [scheme, setScheme] = useState<Scheme>(numbering.prefix === null ? "year" : "prefix");
  const [nextNumber, setNextNumber] = useState("");
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspace["invoice-numbering"].$put({
        query: { today: localDateOf(new Date()) },
        json: inputFrom(new FormData(event.currentTarget)),
      });
      if (response.ok) {
        setSaved(true);
        setNextNumber("");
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
    <form onSubmit={submit} noValidate aria-labelledby="invoice-numbering" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="invoice-numbering" className="text-lg font-semibold tracking-tight">
          Invoice numbering
        </h2>
        <p className="text-sm text-stone-600">
          The next finalised invoice gets number {numbering.nextInvoiceNumber}.
        </p>
      </div>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="scheme" className="font-medium">
          Invoice numbers
        </label>
        <select
          id="scheme"
          name="scheme"
          value={scheme}
          onChange={(event) => setScheme(event.target.value as Scheme)}
          className={inputClass}
        >
          {schemes.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {scheme === "prefix" && (
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="prefix" className="font-medium">
            Prefix
          </label>
          <input
            id="prefix"
            name="prefix"
            defaultValue={numbering.prefix ?? ""}
            placeholder="INV-"
            {...problem.describedBy("prefix")}
            className={inputClass}
          />
          {problem.fieldError("prefix")}
        </div>
      )}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="nextNumber" className="font-medium">
          Next number
        </label>
        <input
          id="nextNumber"
          name="nextNumber"
          inputMode="numeric"
          value={nextNumber}
          onChange={(event) => setNextNumber(event.target.value)}
          placeholder={String(numbering.nextNumber)}
          {...problem.describedBy("nextNumber")}
          className={inputClass}
        />
        <p className="text-stone-500">
          Leave empty to keep counting. To continue the numbers of another tool, enter the next one; it must be above
          every number already used.
        </p>
        {problem.fieldError("nextNumber")}
      </div>
      <p role="status" className="text-sm text-stone-600">
        {saved && "Numbering saved."}
      </p>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Save numbering
      </button>
    </form>
  );
}
