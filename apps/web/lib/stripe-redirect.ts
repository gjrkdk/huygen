"use client";

import { useState } from "react";
import { useFormProblem } from "@/lib/form-problem";

export function useStripeRedirect(failed: string) {
  const problem = useFormProblem([]);
  const [redirecting, setRedirecting] = useState(false);

  async function redirectTo(stripePage: () => Promise<Response>) {
    setRedirecting(true);
    problem.clear();
    try {
      const response = await stripePage();
      if (response.ok) {
        const { url } = (await response.json()) as { url: string };
        window.location.assign(url);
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
