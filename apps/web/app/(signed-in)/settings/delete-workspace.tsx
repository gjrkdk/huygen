"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["name"] as const;

const unexpectedFailure = "The workspace could not be deleted. Try again.";

const buttonClass =
  "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function DeleteWorkspace({ workspaceName }: { workspaceName: string }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function deleteForGood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleting(true);
    problem.clear();
    try {
      const name = String(new FormData(event.currentTarget).get("name") ?? "");
      const response = await browserClient().v1.workspace.$delete({ json: { name } });
      if (response.ok) {
        router.replace("/time");
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section aria-labelledby="delete-workspace" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="delete-workspace" className="text-lg font-semibold tracking-tight">
        Delete the workspace
      </h2>
      <p className="text-sm text-stone-600">
        Deletes the workspace with its clients, projects, time, invoices, Peppol connection, imports and connected apps. The members keep their
        accounts and lose access.
      </p>
      {confirming ? (
        <form onSubmit={deleteForGood} className="flex flex-col gap-3">
          <p className="text-sm text-stone-900">
            This cannot be undone. Invoices may have to be kept for years by law, so download them first from the{" "}
            <Link href="/invoices" className="font-medium underline">
              invoice list
            </Link>
            .
          </p>
          <label htmlFor="delete-workspace-name" className="text-sm font-medium">
            Type {workspaceName} to confirm
          </label>
          <input
            id="delete-workspace-name"
            name="name"
            autoComplete="off"
            className="rounded-md border border-stone-300 px-3 py-2 text-sm"
            {...problem.describedBy("name")}
          />
          {problem.fieldError("name")}
          {problem.formError}
          <div className="flex gap-2">
            <button type="button" disabled={deleting} onClick={() => setConfirming(false)} className={buttonClass}>
              Cancel
            </button>
            <button type="submit" disabled={deleting} className={buttonClass}>
              Delete for good
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${buttonClass} self-start`}>
          Delete the workspace
        </button>
      )}
    </section>
  );
}
