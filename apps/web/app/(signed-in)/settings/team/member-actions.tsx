"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

type Role = "owner" | "admin" | "member";

interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

const buttonClass =
  "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function MemberActions({ member, actorRole, actorUserId }: { member: Member; actorRole: Role; actorUserId: string }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [confirmingOwnership, setConfirmingOwnership] = useState(false);
  const isOwner = actorRole === "owner";
  const name = member.name || member.email;

  if (member.role === "owner" || member.userId === actorUserId) return null;

  async function act(request: () => Promise<Response>, unexpectedFailure: string) {
    setBusy(true);
    problem.clear();
    try {
      const response = await request();
      if (response.ok) {
        setConfirmingRemoval(false);
        setConfirmingOwnership(false);
        router.refresh();
      } else {
        await problem.report(response, unexpectedFailure);
      }
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setBusy(false);
    }
  }

  const param = { userId: member.userId };
  const team = () => browserClient().v1.team;

  function changeRole(role: "admin" | "member") {
    return act(() => team().members[":userId"].role.$put({ param, json: { role } }), "The role could not be changed. Try again.");
  }

  function remove() {
    return act(() => team().members[":userId"].$delete({ param }), `${name} could not be removed. Try again.`);
  }

  function handOverOwnership() {
    return act(() => team().ownership.$post({ json: param }), "The ownership could not be handed over. Try again.");
  }

  const mayRemove = member.role === "member" || isOwner;

  return (
    <div className="flex flex-col items-end gap-2">
      {problem.formError}
      <div className="flex flex-wrap justify-end gap-2">
        {isOwner && member.role === "member" && (
          <button type="button" disabled={busy} onClick={() => changeRole("admin")} className={buttonClass}>
            Make admin
          </button>
        )}
        {isOwner && member.role === "admin" && (
          <>
            <button type="button" disabled={busy} onClick={() => changeRole("member")} className={buttonClass}>
              Make member
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirmingOwnership(true)} className={buttonClass}>
              Make owner
            </button>
          </>
        )}
        {mayRemove && (
          <button type="button" disabled={busy} onClick={() => setConfirmingRemoval(true)} className={buttonClass}>
            Remove
          </button>
        )}
      </div>
      {confirmingRemoval && (
        <div role="alertdialog" aria-label={`Remove ${name}`} className="flex flex-col items-end gap-2 text-right">
          <p className="text-stone-700">
            Remove {name}? Their time stays, shown as {name} (removed). They lose access at once, their connected apps are revoked and
            a running timer is stopped.
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmingRemoval(false)} className={buttonClass}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={remove} className={buttonClass}>
              Remove {name}
            </button>
          </div>
        </div>
      )}
      {confirmingOwnership && (
        <div role="alertdialog" aria-label={`Make ${name} the owner`} className="flex flex-col items-end gap-2 text-right">
          <p className="text-stone-700">Make {name} the owner? You become an admin, and only {name} can hand the ownership back.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirmingOwnership(false)} className={buttonClass}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={handOverOwnership} className={buttonClass}>
              Make {name} the owner
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
