"use client";

import { useState } from "react";
import { useFormProblem } from "@/lib/form-problem";

interface StripePage {
  ok: true;
  json(): Promise<{ url: string }>;
}

type Refusal = Response & { ok: false };

export function useStripeRedirect(failed: string) {
  const problem = useFormProblem([]);
  const [redirecting, setRedirecting] = useState(false);

  async function redirectTo(stripePage: () => Promise<StripePage | Refusal>) {
    setRedirecting(true);
    problem.clear();
    try {
      const response = await stripePage();
      if (response.ok) {
        window.location.assign((await response.json()).url);
        return;
      }
      await problem.report(response, failed);
    } catch {
      problem.fail(failed);
    }
    setRedirecting(false);
  }

  return { formError: problem.formError, redirecting, redirectTo };
}
