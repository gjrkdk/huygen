"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The draft invoice could not be deleted. Try again.";

const buttonClass = "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60";

export function DeleteDraftInvoice({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function remove() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].$delete({ param: { id: invoiceId } });
      if (response.ok) {
        router.push("/invoices");
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
        setSubmitting(false);
      }
    } catch {
      problem.fail(unexpectedFailure);
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      {problem.formError}
      {confirming ? (
        <>
          <p className="text-sm text-stone-600">
            Delete this draft? Its time entries are no longer on an invoice: they can be changed, deleted and put on a new
            draft.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={remove}
              className="rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              Yes, delete draft
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirming(false)} className={buttonClass}>
              Keep draft
            </button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" onClick={() => setConfirming(true)} className={buttonClass}>
            Delete draft
          </button>
        </div>
      )}
    </div>
  );
}
