"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The time entry could not be taken off. Try again.";

export function TakeTimeEntryOff({ invoiceId, timeEntryId, today }: { invoiceId: string; timeEntryId: string; today: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [submitting, setSubmitting] = useState(false);

  async function takeOff() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.invoices[":id"]["time-entries"][":timeEntryId"].$delete({
        param: { id: invoiceId, timeEntryId },
        query: { today },
      });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {problem.formError}
      <button
        type="button"
        disabled={submitting}
        onClick={takeOff}
        className="rounded-md px-2 py-0.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-60"
      >
        Take off
      </button>
    </>
  );
}
