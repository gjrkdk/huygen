"use client";

import { useState } from "react";
import type { ActivityTexts } from "@/lib/activity-texts";
import { useFormProblem } from "@/lib/form-problem";
import type { SuggestionFromMoments } from "@/lib/suggestions";

type Place = SuggestionFromMoments["places"][number];

const noFields: readonly never[] = [];

export function NeverSuggestPlace({ place, texts, onNeverSuggest }: { place: Place; texts: ActivityTexts; onNeverSuggest: () => Promise<Response> }) {
  const problem = useFormProblem(noFields);
  const [submitting, setSubmitting] = useState(false);

  async function neverSuggest() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await onNeverSuggest();
      if (!response.ok) await problem.report(response, texts.neverSuggestFailed);
    } catch {
      problem.fail(texts.neverSuggestFailed);
    }
    setSubmitting(false);
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" disabled={submitting} onClick={neverSuggest} className="text-xs font-medium text-stone-600 underline hover:text-stone-900 disabled:opacity-60">
        {texts.neverSuggestFrom} {place.name} ({texts.placeKinds[place.kind]})
      </button>
      {problem.formError}
    </div>
  );
}
