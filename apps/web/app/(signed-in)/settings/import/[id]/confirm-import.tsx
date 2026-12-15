"use client";

import Link from "next/link";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const unexpectedFailure = "The import could not be written.";

export function ConfirmImport({ id, summary }: { id: string; summary: string }) {
  const problem = useFormProblem([]);
  const [submitting, setSubmitting] = useState(false);
  const [imported, setImported] = useState<number | null>(null);

  async function confirm() {
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.imports[":id"].confirm.$post({ param: { id } });
      if (response.ok) setImported((await response.json()).counts.timeEntries.new);
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  if (imported !== null) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p role="status">Imported. {imported === 1 ? "1 time entry was" : `${imported} time entries were`} added.</p>
        <Link href="/time" className="self-start font-medium underline">
          See your time
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {problem.formError}
      <p className="text-sm text-stone-600">{summary}</p>
      <button
        type="button"
        onClick={confirm}
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Import into Huygen
      </button>
    </div>
  );
}
