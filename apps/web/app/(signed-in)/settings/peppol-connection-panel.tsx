"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

export interface PeppolConnection {
  status: "not_connected" | "pending" | "verified";
  verificationUrl: string | null;
}

const unexpectedFailure = "The workspace could not be connected to Peppol. Try again.";

const statusText: Record<PeppolConnection["status"], string> = {
  not_connected: "Not connected. Connect to send invoices over Peppol. Huygen registers your workspace to send only; receiving stays where it is now.",
  pending: "Pending. The provider verifies your company before you can send. Complete the identity check to continue.",
  verified: "Verified. Your workspace can send invoices over Peppol.",
};

export function PeppolConnectionPanel({ connection }: { connection: PeppolConnection }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [connecting, setConnecting] = useState(false);

  async function connect() {
    setConnecting(true);
    problem.clear();
    try {
      const response = await browserClient().v1.workspace["peppol-connection"].$post();
      if (response.ok) router.refresh();
      else await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    } finally {
      setConnecting(false);
    }
  }

  return (
    <section aria-label="Peppol" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 className="text-lg font-semibold tracking-tight">Peppol</h2>
      <p className="text-sm text-stone-600">{statusText[connection.status]}</p>
      {problem.formError}
      {connection.status === "not_connected" && (
        <div>
          <button
            type="button"
            disabled={connecting}
            onClick={connect}
            className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
          >
            Connect to Peppol
          </button>
        </div>
      )}
      {connection.status === "pending" && connection.verificationUrl && (
        <a
          href={connection.verificationUrl}
          target="_blank"
          rel="noreferrer"
          className="self-start text-sm font-medium text-stone-900 underline"
        >
          Complete the identity check
        </a>
      )}
    </section>
  );
}
