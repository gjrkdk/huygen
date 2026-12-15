"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const fieldNames = ["token", "accountId"] as const;

const unexpectedFailure = "Harvest could not be fetched.";

export function HarvestImportForm() {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    problem.clear();
    const data = new FormData(event.currentTarget);
    try {
      const response = await browserClient().v1.imports.harvest.$post({
        json: { token: String(data.get("token")), accountId: String(data.get("accountId")) },
      });
      if (response.ok) {
        router.push(`/settings/import/${(await response.json()).id}`);
        return;
      }
      await problem.report(response, unexpectedFailure);
    } catch {
      problem.fail(unexpectedFailure);
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="harvest-import" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="harvest-import" className="text-lg font-semibold tracking-tight">
          Harvest
        </h2>
        <p className="text-sm text-stone-600">
          Create a personal access token in Harvest under Developers. Huygen uses it only while fetching and never stores it.
          Only your own time comes over; with an admin token you pick yourself in the next step.
        </p>
      </div>
      {problem.formError}
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="token" className="font-medium">
          Personal access token
        </label>
        <input
          id="token"
          name="token"
          type="password"
          autoComplete="off"
          {...problem.describedBy("token")}
          className="rounded-md border border-stone-300 px-3 py-2 aria-invalid:border-red-700"
        />
        {problem.fieldError("token")}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="accountId" className="font-medium">
          Account id
        </label>
        <input
          id="accountId"
          name="accountId"
          autoComplete="off"
          {...problem.describedBy("accountId")}
          className="rounded-md border border-stone-300 px-3 py-2 aria-invalid:border-red-700"
        />
        {problem.fieldError("accountId")}
      </div>
      <p role="status" className="text-sm text-stone-600">
        {submitting &&
          "Fetching your Harvest account. This can take a while for years of time; when Harvest asks Huygen to slow down, it waits and continues."}
      </p>
      <button
        type="submit"
        disabled={submitting}
        className="self-start rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
      >
        Fetch from Harvest
      </button>
    </form>
  );
}
