"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

export interface WorkspaceOfAccount {
  id: string;
  name: string;
}

export interface AccountDeletion {
  email: string;
  deletedWorkspaces: WorkspaceOfAccount[];
  blockingWorkspaces: WorkspaceOfAccount[];
}

const fieldNames = ["email"] as const;

const unexpectedFailure = "Your account could not be deleted. Try again.";

const buttonClass =
  "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

function Blocked({ workspace }: { workspace: WorkspaceOfAccount }) {
  return (
    <p className="text-sm text-stone-900">
      You own {workspace.name}, which has other members. Hand the ownership to an admin or delete that workspace first. Switch to it to find
      both in its settings.
    </p>
  );
}

function RetentionWarning({ withInvoiceList }: { withInvoiceList: boolean }) {
  return (
    <p className="text-sm text-stone-900">
      This cannot be undone. Invoices may have to be kept for years by law, so download them first
      {withInvoiceList ? (
        <>
          {" "}
          from the{" "}
          <Link href="/invoices" className="font-medium underline">
            invoice list
          </Link>{" "}
          of each workspace that is deleted
        </>
      ) : null}
      .
    </p>
  );
}

function GoingWithTheAccount({ workspaces }: { workspaces: WorkspaceOfAccount[] }) {
  if (workspaces.length === 0) return <p className="text-sm text-stone-900">No workspace is deleted with your account.</p>;
  return (
    <>
      <p className="text-sm text-stone-900">These workspaces are deleted with your account, with their clients, projects, time and invoices:</p>
      <ul aria-label="Deleted with your account" className="list-disc pl-5 text-sm text-stone-900">
        {workspaces.map(({ id, name }) => (
          <li key={id}>{name}</li>
        ))}
      </ul>
    </>
  );
}

export function DeleteAccount({ deletion, withInvoiceList }: { deletion: AccountDeletion; withInvoiceList: boolean }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [blocking] = deletion.blockingWorkspaces;

  async function deleteForGood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleting(true);
    problem.clear();
    try {
      const email = String(new FormData(event.currentTarget).get("email") ?? "");
      const response = await browserClient().v1.account.$delete({ json: { email } });
      if (response.ok) {
        router.replace("/sign-in");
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
    <section aria-labelledby="delete-account" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="delete-account" className="text-lg font-semibold tracking-tight">
        Delete your account
      </h2>
      <p className="text-sm text-stone-600">
        Deletes your name, email address and password, and signs you out everywhere. You leave the workspaces of others; the time you logged
        there stays, under Deleted user. Your machines are deleted too, with their tokens and everything they reported. Your
        calendar links are deleted too.
      </p>
      {blocking ? (
        <Blocked workspace={blocking} />
      ) : confirming ? (
        <form onSubmit={deleteForGood} className="flex flex-col gap-3">
          <GoingWithTheAccount workspaces={deletion.deletedWorkspaces} />
          <RetentionWarning withInvoiceList={withInvoiceList} />
          <label htmlFor="delete-account-email" className="text-sm font-medium">
            Type {deletion.email} to confirm
          </label>
          <input
            id="delete-account-email"
            name="email"
            type="email"
            autoComplete="off"
            className="rounded-md border border-stone-300 px-3 py-2 text-sm"
            {...problem.describedBy("email")}
          />
          {problem.fieldError("email")}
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
          Delete your account
        </button>
      )}
    </section>
  );
}
