"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { localDateOf } from "@/lib/local-date";
import { sendMethodLabels, type SendMethod } from "../invoice-labels";

export interface InvoiceSendShown {
  id: string;
  method: SendMethod;
  occurredAt: string;
  recipients: string[];
}

const unexpectedFailure = "The invoice could not be marked as sent. Try again.";

function formatMoment(occurredAt: string) {
  return new Date(occurredAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function InvoiceSends({ invoiceId, sends }: { invoiceId: string; sends: InvoiceSendShown[] }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [submitting, setSubmitting] = useState(false);

  async function markAsSent() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"].sends.$post({
        param: { id: invoiceId },
        query: { today: localDateOf(new Date()) },
      });
      if (response.status === 201) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Sends" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Sends</h2>
      {sends.length === 0 ? (
        <p className="text-sm text-stone-600">Not sent yet.</p>
      ) : (
        <ol aria-label="Send history" className="flex flex-col gap-1 text-sm">
          {sends.map((send) => (
            <li key={send.id}>
              {formatMoment(send.occurredAt)}: {sendMethodLabels[send.method]}
              {send.recipients.length > 0 && ` to ${send.recipients.join(", ")}`}
            </li>
          ))}
        </ol>
      )}
      {problem.formError}
      <div>
        <button
          type="button"
          disabled={submitting}
          onClick={markAsSent}
          className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-60"
        >
          Mark as sent
        </button>
      </div>
      <p className="text-xs text-stone-500">Use this when the invoice went out another way than from Huygen.</p>
    </section>
  );
}
