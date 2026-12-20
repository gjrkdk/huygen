"use client";

import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

export interface PortalTexts {
  openPortal: string;
  portalFailed: string;
}

export function PortalButton({ texts }: { texts: PortalTexts }) {
  const problem = useFormProblem([]);
  const [opening, setOpening] = useState(false);

  async function open() {
    setOpening(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspace.plan.portal.$post();
      if (response.ok) {
        window.location.assign((await response.json()).url);
        return;
      }
      await problem.report(response, texts.portalFailed);
    } catch {
      problem.fail(texts.portalFailed);
    }
    setOpening(false);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {problem.formError}
      <button
        type="button"
        disabled={opening}
        onClick={open}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-50 disabled:opacity-60"
      >
        {texts.openPortal}
      </button>
    </div>
  );
}
