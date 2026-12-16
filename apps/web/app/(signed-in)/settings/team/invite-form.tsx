"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["email", "role"] as const;

const unexpectedFailure = "The invitation could not be sent. Try again.";

export function InviteForm({ invitesAdmins }: { invitesAdmins: boolean }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email"));
    const role = String(data.get("role")) === "admin" ? "admin" : "member";
    setSentTo(null);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.team.invitations.$post({ json: { email, role } });
      if (response.ok) {
        form.reset();
        setSentTo(email);
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="invite" className="flex flex-col gap-4 border-t border-stone-200 pt-6">
      <div className="flex flex-col gap-1">
        <h2 id="invite" className="text-lg font-semibold tracking-tight">
          Invite a colleague
        </h2>
        <p className="text-sm text-stone-600">They get an email with a link to join. The link works once, for 7 days.</p>
      </div>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="invite-email" className="font-medium">
          Email address
        </label>
        <input
          id="invite-email"
          name="email"
          type="email"
          required
          {...problem.describedBy("email")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 aria-invalid:border-red-700"
        />
        {problem.fieldError("email")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="invite-role" className="font-medium">
          Role
        </label>
        <select
          id="invite-role"
          name="role"
          defaultValue="member"
          {...problem.describedBy("role")}
          className="rounded-md border border-stone-300 bg-white px-3 py-2"
        >
          <option value="member">Member: logs their own time</option>
          {invitesAdmins && <option value="admin">Admin: runs the workspace</option>}
        </select>
        {problem.fieldError("role")}
      </div>
      {sentTo && (
        <p role="status" className="text-sm text-stone-600">
          Invitation sent to {sentTo}.
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Send invitation
      </button>
    </form>
  );
}
