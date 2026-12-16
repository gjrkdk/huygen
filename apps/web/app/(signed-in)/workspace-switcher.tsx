"use client";

import Link from "next/link";
import { useState, type ChangeEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { startPath } from "@/lib/return-path";

export interface SwitchableWorkspace {
  id: string;
  name: string | null;
  current: boolean;
}

export const unnamedWorkspace = "Unnamed workspace";

export function WorkspaceSwitcher({ workspaces }: { workspaces: SwitchableWorkspace[] }) {
  const current = workspaces.find((workspace) => workspace.current);
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);

  async function switchTo(event: ChangeEvent<HTMLSelectElement>) {
    setSwitching(true);
    setFailed(false);
    const response = await browserClient()
      .v1.session.workspace.$put({ json: { workspaceId: event.target.value } })
      .catch(() => undefined);
    if (response?.ok) {
      window.location.assign(startPath);
      return;
    }
    setFailed(true);
    setSwitching(false);
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Workspace"
        value={current?.id}
        onChange={switchTo}
        disabled={switching}
        className="rounded-md border border-stone-300 bg-white px-2 py-1"
      >
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name ?? unnamedWorkspace}
          </option>
        ))}
      </select>
      <Link href="/workspaces/new" className="text-stone-600 hover:text-stone-900">
        New workspace
      </Link>
      {failed && (
        <p role="alert" className="text-red-700">
          The workspace could not be switched.
        </p>
      )}
    </div>
  );
}
