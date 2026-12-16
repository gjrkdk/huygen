"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { nextInvoiceNumberOf } from "@/lib/next-invoice-number";

const unexpectedFailure = "The import could not be written.";

const fieldNames = ["invoiceNumbering", "prefix", "nextNumber"] as const;

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700";

interface NumberingSuggestion {
  highestNumber: string;
  prefix: string | null;
  nextNumber: number;
}

function numberingFrom(data: FormData) {
  if (data.get("setNumbering") !== "on") return null;
  const prefix = String(data.get("prefix") ?? "").trim();
  return { prefix: prefix === "" ? null : prefix, nextNumber: Number(String(data.get("nextNumber") ?? "").trim()) };
}

function NumberingChoice({ suggestion, problem }: { suggestion: NumberingSuggestion; problem: ReturnType<typeof useFormProblem<(typeof fieldNames)[number]>> }) {
  const [setNumbering, setSetNumbering] = useState(true);
  const [prefix, setPrefix] = useState(suggestion.prefix ?? "");
  const [nextNumber, setNextNumber] = useState(String(suggestion.nextNumber));
  const nextInvoiceNumber = nextInvoiceNumberOf(prefix, nextNumber, new Date().getUTCFullYear());
  return (
    <fieldset aria-describedby="numbering-suggestion" className="flex flex-col gap-3 text-sm">
      <legend className="text-lg font-semibold tracking-tight">Invoice numbering</legend>
      <p id="numbering-suggestion" className="text-stone-600">
        Your highest invoice number in Harvest is {suggestion.highestNumber}. Huygen can continue after it.
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="setNumbering" checked={setNumbering} onChange={(event) => setSetNumbering(event.target.checked)} />
        Continue the invoice numbering after Harvest
      </label>
      {problem.fieldError("invoiceNumbering")}
      {setNumbering && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor="prefix" className="font-medium">
              Prefix
            </label>
            <input id="prefix" name="prefix" value={prefix}
              onChange={(event) => setPrefix(event.target.value)} {...problem.describedBy("prefix")} className={inputClass} />
            <p className="text-stone-500">Leave empty for a series per year, such as 2026-0001.</p>
            {problem.fieldError("prefix")}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="nextNumber" className="font-medium">
              Next number
            </label>
            <input
              id="nextNumber"
              name="nextNumber"
              inputMode="numeric"
              value={nextNumber}
              onChange={(event) => setNextNumber(event.target.value)}
              {...problem.describedBy("nextNumber")}
              className={inputClass}
            />
            {problem.fieldError("nextNumber")}
          </div>
          {nextInvoiceNumber && (
            <p id="next-invoice-number" aria-live="polite" className="text-stone-600">
              The next finalised invoice gets number {nextInvoiceNumber}.
            </p>
          )}
        </>
      )}
    </fieldset>
  );
}

export function ConfirmImport({ id, summary, numbering }: { id: string; summary: string; numbering: NumberingSuggestion | null }) {
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [imported, setImported] = useState<number | null>(null);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invoiceNumbering = numberingFrom(new FormData(event.currentTarget));
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].confirm.$post({ param: { id }, json: { invoiceNumbering } });
      if (response.ok) setImported((await response.json()).counts.timeEntries.new);
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  if (imported !== null) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p role="status">Imported. {imported === 1 ? "1 time entry was" : `${imported} time entries were`} added.</p>
        <Link href="/time" className="self-start font-medium underline">
          See your time
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={confirm} noValidate className="flex flex-col gap-4">
      {numbering && <NumberingChoice suggestion={numbering} problem={problem} />}
      {problem.formError}
      <p className="text-sm text-stone-600">{summary}</p>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Import into Huygen
      </button>
    </form>
  );
}
