"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { formatDate } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["paidOn"] as const;

const unexpectedFailure = "The payment could not be saved. Try again.";

export function InvoicePayment({ invoiceId, paidOn, today }: { invoiceId: string; paidOn: string | null; today: string }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function save(request: () => Promise<Response>) {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  function markAsPaid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen = String(new FormData(event.currentTarget).get("paidOn") ?? "");
    if (!chosen) return problem.failField("paidOn", "Give the payment date.");
    return save(() => browserClient().v1.invoices[":id"].payment.$put({ param: { id: invoiceId }, query: { today }, json: { paidOn: chosen } }));
  }

  function clearPayment() {
    return save(() => browserClient().v1.invoices[":id"].payment.$delete({ param: { id: invoiceId }, query: { today } }));
  }

  return (
    <section aria-labelledby="payment" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="payment" className="text-lg font-semibold tracking-tight">
        Payment
      </h2>
      {problem.formError}
      {paidOn ? (
        <div className="flex items-center gap-3 text-sm">
          <p>Paid in full on {formatDate(paidOn)}.</p>
          <button
            type="button"
            disabled={submitting}
            onClick={clearPayment}
            className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60"
          >
            Undo payment
          </button>
        </div>
      ) : (
        <form onSubmit={markAsPaid} noValidate className="flex items-end gap-3">
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Payment date
              <input
                name="paidOn"
                type="date"
                defaultValue={today}
                {...problem.describedBy("paidOn")}
                className="rounded-md border border-stone-300 bg-white px-3 py-2 font-normal aria-invalid:border-red-700"
              />
            </label>
            {problem.fieldError("paidOn")}
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Mark as paid
          </button>
        </form>
      )}
      <p className="text-xs text-stone-500">The full amount is paid at once.</p>
    </section>
  );
}
