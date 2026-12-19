"use client";

import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";

type Status = keyof CalendarTexts["statuses"];

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

export function CalendarConnection({ status, texts }: { status: Status; texts: CalendarTexts }) {
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile.calendars.google.$post();
      if (response.ok) {
        window.location.assign((await response.json()).redirectTo);
        return;
      }
      await problem.report(response, texts.unreachable);
    } catch {
      problem.fail(texts.unreachable);
    }
    setBusy(false);
  }

  return (
    <section aria-labelledby="calendar" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="calendar" className="text-lg font-semibold tracking-tight">
        {texts.calendar}
      </h2>
      <p className="text-sm text-stone-600">{texts.explanation}</p>
      {texts.problem && (
        <p role="alert" className="text-sm text-red-700">
          {texts.problem}
        </p>
      )}
      {problem.formError}
      <p className="text-sm">
        <span className="font-medium">{texts.googleCalendar}:</span> {texts.statuses[status]}
      </p>
      {status !== "connected" && (
        <button type="button" onClick={connect} disabled={busy} className={buttonClass}>
          {status === "disconnected" ? texts.connectAgain : texts.connect}
        </button>
      )}
    </section>
  );
}
