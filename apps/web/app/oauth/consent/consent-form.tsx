"use client";

import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const noFields = [] as const;

type Access = "full" | "read_only";

const accessLevels: { value: Access; label: string; description: string }[] = [
  {
    value: "read_only",
    label: "Read only",
    description: "It can read clients, projects, time and invoices, and change nothing.",
  },
  {
    value: "full",
    label: "Full access",
    description: "It can do what you can do in this workspace: read and change clients, projects, time and invoices.",
  },
];

interface Props {
  app: { name: string; uri: string | null };
  workspaceName: string | null;
  returnsTo: string;
}

export function ConsentForm({ app, workspaceName, returnsTo }: Props) {
  const problem = useFormProblem(noFields);
  const [deciding, setDeciding] = useState(false);
  const [access, setAccess] = useState<Access>("read_only");
  const workspace = workspaceName ?? "your workspace";

  async function decide(allow: boolean) {
    setDeciding(true);
    problem.clear();
    const query = window.location.search.slice(1);
    const response = await browserClient().v1.oauth.consent.$post({ json: allow ? { query, allow, access } : { query, allow } });
    if (response.ok) {
      window.location.assign((await response.json()).redirectTo);
      return;
    }
    await problem.report(response, "Something went wrong. Start connecting the app again.");
    setDeciding(false);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Connect {app.name} to Huygen</h1>
      <div className="flex flex-col gap-2 text-sm text-stone-700">
        <p>
          <span className="font-medium text-stone-900">{app.name}</span>
          {app.uri && <span className="text-stone-500"> ({app.uri})</span>} asks for access to{" "}
          <span className="font-medium text-stone-900">{workspace}</span>.
        </p>
        <p>It acts as you, in this workspace only. You can revoke it at any time in the settings.</p>
        <p>
          The app gave its name itself. After you answer, Huygen sends you back to{" "}
          <span className="font-medium text-stone-900">{returnsTo}</span>. Allow it only if you started connecting this app there.
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-stone-900">How much may {app.name} do?</legend>
        {accessLevels.map((level) => (
          <label key={level.value} className="flex gap-3 rounded-md border border-stone-300 p-3 text-sm has-[:checked]:border-stone-900">
            <input
              type="radio"
              name="access"
              value={level.value}
              checked={access === level.value}
              onChange={() => setAccess(level.value)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-stone-900">{level.label}</span>
              <span className="text-stone-600">{level.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {problem.formError}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={deciding}
          onClick={() => decide(true)}
          className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          Allow
        </button>
        <button
          type="button"
          disabled={deciding}
          onClick={() => decide(false)}
          className="rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </main>
  );
}
