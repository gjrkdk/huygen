"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The import could not be undone. Try again.";

export function UndoImport({ id }: { id: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [asking, setAsking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function undo() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].undo.$post({ param: { id } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="self-start rounded-md px-2 py-0.5 text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900"
      >
        Undo
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      {problem.formError}
      <p>
        Undoing removes the time entries, tasks, projects and clients this import created. Clients, projects and tasks that were
        already in Huygen stay, and so does one it created that now has your own time or an invoice. You can import again
        afterwards.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={undo}
          disabled={submitting}
          className="rounded-md bg-stone-900 px-3 py-1.5 font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          Undo import
        </button>
        <button
          type="button"
          onClick={() => setAsking(false)}
          disabled={submitting}
          className="rounded-md px-3 py-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        >
          Keep it
        </button>
      </div>
    </div>
  );
}
