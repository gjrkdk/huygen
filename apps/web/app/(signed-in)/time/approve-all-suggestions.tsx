"use client";

import { useState } from "react";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";

const noFields: readonly never[] = [];

export function ApproveAllSuggestions({ texts, onApproveAll }: { texts: CalendarTexts; onApproveAll: () => Promise<Response> }) {
  const problem = useFormProblem(noFields);
  const [submitting, setSubmitting] = useState(false);

  async function approveAll() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await onApproveAll();
      if (!response.ok) await problem.report(response, texts.approveAllFailed);
    } catch {
      problem.fail(texts.approveAllFailed);
    }
    setSubmitting(false);
  }

  return (
    <div className="flex flex-col items-end gap-1 text-sm">
      <button
        type="button"
        disabled={submitting}
        onClick={approveAll}
        className="rounded-md border border-stone-300 bg-white px-2 py-1 font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
      >
        {texts.approveAll}
      </button>
      {problem.formError}
    </div>
  );
}
