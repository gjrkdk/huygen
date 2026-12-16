"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { formatDate, formatDays } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

interface DraftDates {
  id: string;
  invoiceDate: string | null;
  dueDate: string | null;
  includesTimeSpecification: boolean;
  includesPeople: boolean;
  paymentTermDays: number;
  datesThatApply: { invoiceDate: string; dueDate: string };
}

const fieldNames = ["invoiceDate", "dueDate", "includesTimeSpecification", "includesPeople"] as const;

const unexpectedFailure = "The draft could not be saved. Try again.";

const inputClass = "rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700";

function chosenDate(data: FormData, name: "invoiceDate" | "dueDate") {
  return String(data.get(name) ?? "") || null;
}

export function DraftDatesForm({ draft, today }: { draft: DraftDates; today: string }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { invoiceDate, dueDate } = draft.datesThatApply;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const data = new FormData(event.currentTarget);
    const json = {
      invoiceDate: chosenDate(data, "invoiceDate"),
      dueDate: chosenDate(data, "dueDate"),
      includesTimeSpecification: data.get("includesTimeSpecification") === "on",
      includesPeople: data.get("includesPeople") === "on",
    };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].$patch({ param: { id: draft.id }, query: { today }, json });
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
    <form onSubmit={submit} aria-labelledby="draft-dates" className="flex flex-col gap-4">
      <h2 id="draft-dates" className="text-lg font-semibold tracking-tight">
        Dates and PDF
      </h2>
      <p className="text-sm text-stone-600">
        Invoice date <span className="font-medium text-stone-900">{formatDate(invoiceDate)}</span>, due date{" "}
        <span className="font-medium text-stone-900">{formatDate(dueDate)}</span>
      </p>
      {problem.formError}
      <div className="flex gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Invoice date
            <input
              name="invoiceDate"
              type="date"
              defaultValue={draft.invoiceDate ?? ""}
              {...problem.describedBy("invoiceDate")}
              className={inputClass}
            />
          </label>
          <p className="text-sm text-stone-600">Leave it empty for the day you finalise.</p>
          {problem.fieldError("invoiceDate")}
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Due date
            <input
              name="dueDate"
              type="date"
              defaultValue={draft.dueDate ?? ""}
              {...problem.describedBy("dueDate")}
              className={inputClass}
            />
          </label>
          <p className="text-sm text-stone-600">
            Leave it empty for {formatDays(draft.paymentTermDays)} after the invoice date, the payment term.
          </p>
          {problem.fieldError("dueDate")}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            name="includesTimeSpecification"
            type="checkbox"
            defaultChecked={draft.includesTimeSpecification}
            {...problem.describedBy("includesTimeSpecification")}
          />
          Include the time specification in the PDF
        </label>
        {problem.fieldError("includesTimeSpecification")}
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            name="includesPeople"
            type="checkbox"
            defaultChecked={draft.includesPeople}
            {...problem.describedBy("includesPeople")}
          />
          Show who did the work in the time specification
        </label>
        {problem.fieldError("includesPeople")}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          Save dates
        </button>
        {saved && (
          <p role="status" className="text-sm text-stone-600">
            Saved
          </p>
        )}
      </div>
    </form>
  );
}
