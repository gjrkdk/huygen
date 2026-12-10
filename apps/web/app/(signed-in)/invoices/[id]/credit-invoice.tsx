"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";

const unexpectedFailure = "The invoice could not be credited. Try again.";

const buttonClass = "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60";

export function CreditInvoice({ invoiceId, number }: { invoiceId: string; number: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function credit() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].credit.$post({
        param: { id: invoiceId },
        query: { today: localDateOf(new Date()) },
      });
      if (response.status === 201) {
        const creditNote = await response.json();
        router.push(`/invoices/${creditNote.id}`);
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
    <div className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      {problem.formError}
      {confirming ? (
        <>
          <p className="text-sm text-stone-600">
            Credit invoice {number} in full? A credit note with the next number and today&apos;s date cancels it, and its
            time entries can be invoiced again. This cannot be undone.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={credit}
              className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
            >
              Yes, credit
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirming(false)} className={buttonClass}>
              Keep invoice
            </button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" onClick={() => setConfirming(true)} className={buttonClass}>
            Credit invoice
          </button>
        </div>
      )}
    </div>
  );
}
