"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

export interface ConnectedApp {
  id: string;
  name: string;
  workspaceName: string | null;
  access: "full" | "read_only";
  lastUsedAt: string | null;
}

const accessText: Record<ConnectedApp["access"], string> = {
  full: "Full access",
  read_only: "Read only",
};

const unexpectedFailure = "The app could not be revoked. Try again.";

function lastUse(lastUsedAt: string | null) {
  if (!lastUsedAt) return "Not used yet";
  return `Last used ${new Date(lastUsedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`;
}

export function ConnectedAppsPanel({ apps }: { apps: ConnectedApp[] }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [revoking, setRevoking] = useState<string | null>(null);

  async function revoke(id: string) {
    setRevoking(id);
    problem.clear();
    try {
      const response = await browserClient().v1["connected-apps"][":id"].$delete({ param: { id } });
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setRevoking(null);
    }
  }

  return (
    <section aria-label="Connected apps" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Connected apps</h2>
      <p className="text-sm text-stone-600">
        Agents such as Claude or Cursor that you connected through MCP. Revoking an app stops it at once.
      </p>
      {problem.formError}
      {apps.length === 0 ? (
        <p className="text-sm text-stone-600">No apps are connected.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-stone-200">
          {apps.map((app) => (
            <li key={app.id} aria-label={app.name} className="flex items-center justify-between gap-4 py-3">
              <div className="flex flex-col gap-0.5 text-sm">
                <span className="font-medium text-stone-900">{app.name}</span>
                <span className="text-stone-600">
                  {accessText[app.access]} to {app.workspaceName ?? "your workspace"}
                </span>
                <span className="text-stone-500">{lastUse(app.lastUsedAt)}</span>
              </div>
              <button
                type="button"
                disabled={revoking !== null}
                onClick={() => revoke(app.id)}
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
