"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

const deletions = {
  client: (id: string) => browserClient().v1.clients[":id"].$delete({ param: { id } }),
  project: (id: string) => browserClient().v1.projects[":id"].$delete({ param: { id } }),
};

export function DeleteUnused({ kind, id }: { kind: keyof typeof deletions; id: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const unexpectedFailure = `The ${kind} could not be deleted. Try again.`;

  function ask() {
    problem.clear();
    setConfirming(true);
  }

  async function remove() {
    setSubmitting(true);
    try {
      const response = await deletions[kind](id);
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setConfirming(false);
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {problem.formError}
      {confirming ? (
        <>
          <p className="text-stone-600">Delete this {kind}?</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={remove}
              className="rounded-md bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
            >
              Yes, delete {kind}
            </button>
            <button type="button" disabled={submitting} onClick={() => setConfirming(false)} className={buttonClass}>
              Keep {kind}
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={ask} className={`self-start ${buttonClass}`}>
          Delete {kind}
        </button>
      )}
    </div>
  );
}
