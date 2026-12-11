"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

export type PeppolSendStatus = "not_on_peppol" | "sending" | "delivered" | "failed";

export interface PeppolSending {
  status: PeppolSendStatus | null;
  canSend: boolean;
  history: { attemptId: string; occurredAt: string; status: PeppolSendStatus; reason: string | null }[];
}

export const peppolStatusLabels: Record<PeppolSendStatus, string> = {
  not_on_peppol: "Not on Peppol",
  sending: "Sending",
  delivered: "Delivered",
  failed: "Failed",
};

const unexpectedFailure = "The invoice could not be sent over Peppol. Try again.";

function formatMoment(occurredAt: string) {
  return new Date(occurredAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function PeppolSendingPanel({ invoiceId, sending, blockedBecause }: { invoiceId: string; sending: PeppolSending; blockedBecause: string | null }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [submitting, setSubmitting] = useState(false);
  const last = sending.history.at(-1);

  async function send() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"]["peppol-sending"].$post({ param: { id: invoiceId } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Peppol sending" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Peppol</h2>
      {last ? (
        <p className="text-sm">
          <span className="font-medium">{peppolStatusLabels[last.status]}</span>
          <span className="text-stone-600">
            {" "}
            since {formatMoment(last.occurredAt)}
            {last.reason && `. ${last.reason}`}
          </span>
        </p>
      ) : (
        <p className="text-sm text-stone-600">Not sent over Peppol.</p>
      )}
      {problem.formError}
      {sending.canSend && blockedBecause === null && (
        <div>
          <button
            type="button"
            disabled={submitting}
            onClick={send}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            {sending.status === "failed" ? "Try again" : "Send via Peppol"}
          </button>
        </div>
      )}
      {sending.canSend && blockedBecause !== null && <p className="text-sm text-stone-600">{blockedBecause}</p>}
      {sending.history.length > 1 && (
        <ol aria-label="Peppol history" className="flex flex-col gap-1 text-sm text-stone-600">
          {sending.history.map((event, index) => (
            <li key={`${event.attemptId}-${index}`}>
              {formatMoment(event.occurredAt)}: {peppolStatusLabels[event.status]}
              {event.reason && `. ${event.reason}`}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
