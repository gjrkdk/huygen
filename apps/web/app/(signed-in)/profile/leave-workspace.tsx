"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "You could not leave the workspace. Try again.";

const buttonClass =
  "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function LeaveWorkspace() {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

  async function leave() {
    setLeaving(true);
    problem.clear();
    try {
      const response = await browserClient().v1.team.leave.$post();
      if (response.ok) {
        router.replace("/time");
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setLeaving(false);
    }
  }

  return (
    <section aria-labelledby="leave-workspace" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="leave-workspace" className="text-lg font-semibold tracking-tight">
        Leave the workspace
      </h2>
      <p className="text-sm text-stone-600">
        Your time stays in the workspace. You lose access at once, your connected apps are revoked and a running timer is stopped.
      </p>
      {problem.formError}
      {confirming ? (
        <div className="flex gap-2">
          <button type="button" disabled={leaving} onClick={() => setConfirming(false)} className={buttonClass}>
            Cancel
          </button>
          <button type="button" disabled={leaving} onClick={leave} className={buttonClass}>
            Leave for good
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${buttonClass} self-start`}>
          Leave the workspace
        </button>
      )}
    </section>
  );
}
