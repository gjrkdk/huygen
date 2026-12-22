"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActivityTexts } from "@/lib/activity-texts";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

interface Place {
  kind: keyof ActivityTexts["placeKinds"];
  id: string;
  name: string;
}

const noFields: readonly never[] = [];

function NeverSuggestedPlace({ place: { kind, id, name }, texts }: { place: Place; texts: ActivityTexts }) {
  const router = useRouter();
  const problem = useFormProblem(noFields);
  const [submitting, setSubmitting] = useState(false);

  async function suggestAgain() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["never-suggested-places"][":kind"][":id"].$delete({ param: { kind, id: encodeURIComponent(id) } });
      if (response.ok) router.refresh();
      else await problem.report(response, texts.suggestAgainFailed);
    } catch {
      problem.fail(texts.suggestAgainFailed);
    }
    setSubmitting(false);
  }

  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-center justify-between gap-4">
        <span>
          <span className="font-medium">{name}</span>
          <span className="block text-xs text-stone-600">{texts.placeKinds[kind]}</span>
        </span>
        <button
          type="button"
          disabled={submitting}
          onClick={suggestAgain}
          aria-label={`${texts.suggestAgain}: ${name}`}
          className="rounded-md border border-stone-300 px-3 py-2 font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
        >
          {texts.suggestAgain}
        </button>
      </div>
      {problem.formError}
    </li>
  );
}

export function NeverSuggestedPlaces({ places, texts }: { places: Place[]; texts: ActivityTexts }) {
  return (
    <section aria-labelledby="never-suggested" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="never-suggested" className="text-lg font-semibold tracking-tight">
        {texts.neverSuggested}
      </h2>
      <p className="text-sm text-stone-600">{texts.neverSuggestedExplanation}</p>
      <ul className="flex flex-col gap-3">
        {places.map((place) => (
          <NeverSuggestedPlace key={`${place.kind}-${place.id}`} place={place} texts={texts} />
        ))}
      </ul>
    </section>
  );
}
