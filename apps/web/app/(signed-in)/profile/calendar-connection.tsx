"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/browser-api";
import type { CalendarLinkTexts } from "@/lib/calendar-link-texts";
import type { CalendarLink } from "@/lib/calendar-links";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import { CalendarLinks } from "./calendar-links";

type Status = keyof CalendarTexts["statuses"];

type Provider = keyof CalendarTexts["providers"];

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

function ProviderConnection({ provider, status, texts }: { provider: Provider; status: Status; texts: CalendarTexts }) {
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const providerTexts = texts.providers[provider];

  async function connect() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile.calendars[":provider"].$post({ param: { provider } });
      if (response.ok) {
        window.location.assign((await response.json()).redirectTo);
        return;
      }
      await problem.report(response, providerTexts.unreachable);
    } catch {
      problem.fail(providerTexts.unreachable);
    }
    setBusy(false);
  }

  async function disconnect() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile.calendars[":provider"].$delete({ param: { provider } });
      if (response.ok) {
        router.refresh();
        setBusy(false);
        return;
      }
      await problem.report(response, providerTexts.disconnectFailed);
    } catch {
      problem.fail(providerTexts.disconnectFailed);
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-2">
      {texts.problem?.provider === provider && (
        <p role="alert" className="text-sm text-red-700">
          {texts.problem.text}
        </p>
      )}
      {problem.formError}
      <p className="text-sm">
        <span className="font-medium">{providerTexts.calendar}:</span> {texts.statuses[status]}
      </p>
      {status !== "connected" && (
        <button type="button" onClick={connect} disabled={busy} className={buttonClass}>
          {status === "disconnected" ? providerTexts.connectAgain : providerTexts.connect}
        </button>
      )}
      {status !== "not_connected" && (
        <>
          <button type="button" onClick={disconnect} disabled={busy} className={buttonClass}>
            {providerTexts.disconnect}
          </button>
          <p className="text-sm text-stone-600">{providerTexts.whatDisconnectingDoes}</p>
        </>
      )}
    </div>
  );
}

interface CalendarSectionProps {
  calendars: { provider: Provider; status: Status }[];
  texts: CalendarTexts;
  links: CalendarLink[];
  linkTexts: CalendarLinkTexts;
}

export function CalendarSection({ calendars, texts, links, linkTexts }: CalendarSectionProps) {
  return (
    <section aria-labelledby="calendar" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="calendar" className="text-lg font-semibold tracking-tight">
        {texts.calendar}
      </h2>
      {calendars.length > 0 && <p className="text-sm text-stone-600">{texts.explanation}</p>}
      {calendars.map(({ provider, status }) => (
        <ProviderConnection key={provider} provider={provider} status={status} texts={texts} />
      ))}
      <CalendarLinks links={links} texts={linkTexts} />
    </section>
  );
}
