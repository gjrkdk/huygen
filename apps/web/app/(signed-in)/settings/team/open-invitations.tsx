"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { roleText } from "./role-text";

interface OpenInvitation {
  id: string;
  email: string;
  role: "admin" | "member";
  expiresAt: string;
}

const unexpectedFailure = "The invitation could not be revoked. Try again.";

function validUntil(expiresAt: string) {
  return `valid until ${new Date(expiresAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`;
}

export function OpenInvitations({ invitations }: { invitations: OpenInvitation[] }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [revoking, setRevoking] = useState<string | null>(null);

  async function revoke(id: string) {
    setRevoking(id);
    problem.clear();
    try {
      const response = await browserClient().v1.team.invitations[":id"].$delete({ param: { id } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setRevoking(null);
    }
  }

  return (
    <section aria-labelledby="open-invitations" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="open-invitations" className="text-lg font-semibold tracking-tight">
        Open invitations
      </h2>
      {problem.formError}
      {invitations.length === 0 ? (
        <p className="text-sm text-stone-600">There are no open invitations.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-stone-200">
          {invitations.map((invitation) => (
            <li key={invitation.id} aria-label={invitation.email} className="flex items-center justify-between gap-4 py-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-stone-900">{invitation.email}</span>
                <span className="text-stone-600">
                  {roleText[invitation.role]}, {validUntil(invitation.expiresAt)}
                </span>
              </div>
              <button
                type="button"
                disabled={revoking !== null}
                onClick={() => revoke(invitation.id)}
                className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
