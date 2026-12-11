"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate } from "@huygen/api/format";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";

const unexpectedFailure = "The draft could not be finalised. Try again.";

const buttonClass = "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60";

export function FinaliseDraftInvoice({
  invoiceId,
  datesThatApply,
  laterInvoice,
  clientNeedsVatNumber,
}: {
  invoiceId: string;
  datesThatApply: { invoiceDate: string; dueDate: string };
  laterInvoice: { number: string; invoiceDate: string } | null;
  clientNeedsVatNumber: boolean;
}) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function finalise() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].finalise.$post({
        param: { id: invoiceId },
        query: { today: localDateOf(new Date()) },
      });
      if (response.ok) {
        setConfirming(false);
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
    <div className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      {problem.formError}
      {clientNeedsVatNumber && (
        <p className="text-sm text-amber-800">
          This is a reverse charge invoice, which by law carries the client's VAT number, and the client has none. Add it on{" "}
          <Link href="/clients" className="font-medium underline">
            the client
          </Link>{" "}
          to finalise.
        </p>
      )}
      {confirming ? (
        <>
          <p className="text-sm text-stone-600">
            Finalise this draft? It gets the next invoice number, invoice date {formatDate(datesThatApply.invoiceDate)} and
            due date {formatDate(datesThatApply.dueDate)}. After that it can no longer be changed or deleted.
          </p>
          {laterInvoice && (
            <p className="text-sm text-amber-800">
              Invoice {laterInvoice.number} of {formatDate(laterInvoice.invoiceDate)} has a later date than this one. You can
              still finalise.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={finalise}
              className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
            >
              Yes, finalise
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirming(false)} className={buttonClass}>
              Keep as draft
            </button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" disabled={clientNeedsVatNumber} onClick={() => setConfirming(true)} className={buttonClass}>
            Finalise
          </button>
        </div>
      )}
    </div>
  );
}
