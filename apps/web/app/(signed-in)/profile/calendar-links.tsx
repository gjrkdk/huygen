"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { browserClient } from "@/lib/browser-api";
import { calendarGuide } from "@/lib/calendar-guide";
import { calendarLinkRefusalOf } from "@/lib/calendar-link-refusal";
import type { CalendarLinkTexts } from "@/lib/calendar-link-texts";
import type { CalendarLink } from "@/lib/calendar-links";
import { useFormProblem } from "@/lib/form-problem";

function momentIn(locale: string, moment: string) {
  return new Date(moment).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

const fieldNames = ["address"] as const;

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

function CalendarLinkItem({ link, texts }: { link: CalendarLink; texts: CalendarLinkTexts }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [removing, setRemoving] = useState(false);

  async function remove() {
    setRemoving(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["calendar-links"][":id"].$delete({ param: { id: link.id } });
      if (response.ok) router.refresh();
      else await problem.report(response, texts.removeFailed);
    } catch {
      problem.fail(texts.removeFailed);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <li aria-label={link.name} className="flex flex-col gap-2 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5 text-sm">
          <span className="font-medium break-words text-stone-900">{link.name}</span>
          <span className="break-words text-stone-600">
            {link.host}, {texts.endsIn} <code className="font-mono">{link.lastCharacters}</code>
          </span>
          <span suppressHydrationWarning className="text-stone-500">
            {texts.added} {momentIn(texts.dateLocale, link.addedAt)}
          </span>
          {link.stoppedWorkingAt && (
            <>
              <span suppressHydrationWarning className="font-medium text-red-700">
                {texts.stoppedWorkingSince} {momentIn(texts.dateLocale, link.stoppedWorkingAt)}
              </span>
              <span className="text-stone-600">{texts.whatToDo}</span>
            </>
          )}
        </div>
        <button type="button" onClick={remove} disabled={removing} aria-label={`${texts.remove}: ${link.name}`} className={buttonClass}>
          {texts.remove}
        </button>
      </div>
      {problem.formError}
    </li>
  );
}

function AddCalendarLink({ texts }: { texts: CalendarLinkTexts }) {
  const id = useId();
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [adding, setAdding] = useState(false);

  async function report(response: Response) {
    if (response.status === 429) return problem.fail(texts.tooOften);
    const refusal = calendarLinkRefusalOf(await response.clone().json().catch(() => null), texts);
    if (refusal) return problem.failField("address", refusal);
    await problem.report(response, texts.addFailed);
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setAdding(true);
    problem.clear();
    try {
      const address = String(new FormData(form).get("address") ?? "");
      const response = await browserClient().v1.profile["calendar-links"].$post({ json: { address } });
      if (response.ok) {
        form.reset();
        router.refresh();
      } else {
        await report(response);
      }
    } catch {
      problem.fail(texts.addFailed);
    } finally {
      setAdding(false);
    }
  }

  return (
    <form method="post" onSubmit={add} className="flex flex-col gap-3">
      <label htmlFor={`${id}-address`} className="text-sm font-medium">
        {texts.address}
      </label>
      <input
        id={`${id}-address`}
        name="address"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="webcal://"
        className="rounded-md border border-stone-300 px-3 py-2 text-sm"
        {...problem.describedBy("address")}
      />
      {problem.fieldError("address")}
      {problem.formError}
      <button type="submit" disabled={adding} className={buttonClass}>
        {texts.add}
      </button>
    </form>
  );
}

export function CalendarLinks({ links, texts }: { links: CalendarLink[]; texts: CalendarLinkTexts }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-medium text-stone-900">{texts.heading}</h3>
      <p className="text-sm text-stone-600">{texts.explanation}</p>
      <p className="text-sm text-stone-900">{texts.secrecy}</p>
      <p className="text-sm text-stone-600">{texts.ending}</p>
      <a href={calendarGuide} target="_blank" rel="noreferrer" className="self-start text-sm font-medium text-stone-900 underline">
        {texts.guide}
      </a>
      {links.length > 0 && (
        <ul aria-label={texts.heading} className="flex flex-col divide-y divide-stone-200">
          {links.map((link) => (
            <CalendarLinkItem key={link.id} link={link} texts={texts} />
          ))}
        </ul>
      )}
      <AddCalendarLink texts={texts} />
    </div>
  );
}
