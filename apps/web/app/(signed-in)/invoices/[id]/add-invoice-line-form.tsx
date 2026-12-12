"use client";

import { minorUnitsFrom, type Currency } from "@huygen/api/format";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { invalidUnitPrice } from "@/lib/money";

const fieldNames = ["description", "quantity", "unitPrice", "vatRate"] as const;

const unexpectedFailure = "The line could not be added. Try again.";

const inputClass = "rounded-md border border-stone-300 bg-white px-2 py-1 aria-invalid:border-red-700";

interface Props {
  invoiceId: string;
  currency: Currency;
  rateIsFixed: boolean;
  today: string;
}

export function AddInvoiceLineForm({ invoiceId, currency, rateIsFixed, today }: Props) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = minorUnitsFrom(String(data.get("unitPrice")), currency);
    if (amount === undefined) return problem.failField("unitPrice", invalidUnitPrice(currency));
    const vatRate = String(data.get("vatRate") ?? "").trim();
    const json = {
      description: String(data.get("description")),
      quantity: String(data.get("quantity")),
      unitPrice: { amount, currency },
      ...(vatRate && { vatRate }),
    };
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].lines.$post({ param: { id: invoiceId }, query: { today }, json });
      if (response.ok) {
        form.reset();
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
    <form onSubmit={submit} aria-label="Add a line" className="flex flex-col gap-3 text-sm">
      <h2 className="text-lg font-semibold">Add a line</h2>
      <p className="text-stone-600">
        A fixed fee, a licence or a discount. A negative unit price is a discount.{" "}
        {rateIsFixed ? "Under this tax treatment the line has no tax." : "Leave the tax rate empty for the workspace rate."}
      </p>
      {problem.formError}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex grow flex-col gap-1">
          <label className="flex flex-col gap-1 text-stone-600">
            Description
            <input name="description" {...problem.describedBy("description")} className={inputClass} />
          </label>
          {problem.fieldError("description")}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-stone-600">
            Quantity
            <input name="quantity" defaultValue="1" {...problem.describedBy("quantity")} className={`${inputClass} w-24`} />
          </label>
          {problem.fieldError("quantity")}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-stone-600">
            Unit price ({currency})
            <input name="unitPrice" {...problem.describedBy("unitPrice")} className={`${inputClass} w-28`} />
          </label>
          {problem.fieldError("unitPrice")}
        </div>
        {!rateIsFixed && (
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-stone-600">
              Tax (%)
              <input name="vatRate" {...problem.describedBy("vatRate")} className={`${inputClass} w-20`} />
            </label>
            {problem.fieldError("vatRate")}
          </div>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Add line
        </button>
      </div>
    </form>
  );
}
