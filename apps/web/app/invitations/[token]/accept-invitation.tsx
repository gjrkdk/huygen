"use client";

import { useEffect, useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { startPath } from "@/lib/return-path";

const unexpectedFailure = "The invitation could not be accepted. Try again.";

export function AcceptInvitation({ token }: { token: string }) {
  const problem = useFormProblem([]);
  const [submitting, setSubmitting] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => setHydrated(true), []);

  async function accept() {
    setSubmitting(true);
    problem.clear();
    const response = await browserClient()
      .v1.invitations[":token"].accept.$post({ param: { token } })
      .catch(() => undefined);
    if (response?.ok) {
      window.location.assign(startPath);
      return;
    }
    if (response) await problem.report(response, unexpectedFailure);
    else problem.fail(unexpectedFailure);
    setSubmitting(false);
  }

  return (
    <div className="flex flex-col gap-4">
      {problem.formError}
      <button
        type="button"
        onClick={accept}
        disabled={submitting || !hydrated}
        className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Join the workspace
      </button>
    </div>
  );
}
