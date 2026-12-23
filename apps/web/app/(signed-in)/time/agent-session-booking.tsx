"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { AgentDay } from "@/lib/agent-days";
import type { AgentSessionTexts } from "@/lib/agent-session-texts";
import { browserClient } from "@/lib/browser-api";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import { dayHere } from "@/lib/suggestions";
import { destinationIn, DestinationFields } from "./destination-fields";
import type { ProjectOption } from "./project-option";
import { TimesAndNoteFields } from "./times-and-note-fields";

type Booking = NonNullable<AgentDay["sessions"][number]["booking"]>;

type Hour = NonNullable<Booking["timeEntry"]>;

const fieldNames = ["projectId", "taskId", "start", "end", "note"] as const;

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

function shownTimesIn(data: FormData) {
  return { start: String(data.get("start")), end: String(data.get("end")) };
}

async function proposedHour(id: string, date: string, times: { start?: string; end?: string } = {}) {
  const response = await browserClient().v1["agent-sessions"][":id"]["proposed-hour"].$get({ param: { id }, query: { ...dayHere(), date, ...times } });
  return response.ok ? { proposal: await response.json() } : { refusal: response as Response };
}

type Proposal = NonNullable<Awaited<ReturnType<typeof proposedHour>>["proposal"]>;

function nameOf({ project, task, note }: Hour) {
  return [`${project.name} · ${project.client.name}`, task?.name, note].filter(Boolean).join(", ");
}

function BookedHour({ booking: { timeEntry }, texts }: { booking: Booking; texts: AgentSessionTexts }) {
  return (
    <p className="font-medium text-stone-600">
      {timeEntry ? `${texts.bookedAs} ${formatMinutes(timeEntry.durationMinutes ?? timeEntry.minutesBeforeRun)}, ${nameOf(timeEntry)}` : texts.bookedElsewhere}
    </p>
  );
}

function Overlaps({ overlaps, checkFailed, texts }: { overlaps: Proposal["overlaps"]; checkFailed: boolean; texts: AgentSessionTexts }) {
  return (
    <div role="status" className="basis-full text-amber-800">
      {checkFailed && <p>{texts.overlapCheckFailed}</p>}
      {overlaps.length > 0 && (
        <>
          <p>{texts.overlaps}</p>
          <ul>
            {overlaps.map(({ start, end, timeEntry }) => (
              <li key={timeEntry.id}>
                {start} {texts.to} {end}, {nameOf(timeEntry)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function BookingForm({
  sessionId,
  proposal,
  projects,
  texts,
  hourTexts,
  onClose,
}: {
  sessionId: string;
  proposal: Proposal;
  projects: ProjectOption[];
  texts: AgentSessionTexts;
  hourTexts: CalendarTexts;
  onClose: () => void;
}) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);
  const [overlaps, setOverlaps] = useState(proposal.overlaps);
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const checkedTimes = useRef(`${proposal.start} ${proposal.end}`);

  async function showOverlapsOfTimes(event: FormEvent<HTMLFormElement>) {
    const times = shownTimesIn(new FormData(event.currentTarget));
    const asked = `${times.start} ${times.end}`;
    if (asked === checkedTimes.current) return;
    checkedTimes.current = asked;
    setChecking(true);
    const answer = await proposedHour(sessionId, proposal.date, times).catch(() => null);
    if (asked !== checkedTimes.current) return;
    setOverlaps(answer?.proposal?.overlaps ?? []);
    setCheckFailed(!answer?.proposal && answer?.refusal.status !== 422);
    setChecking(false);
  }

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSubmitting(true);
    problem.clear();
    try {
      const response = await browserClient().v1["agent-sessions"][":id"].book.$post({
        param: { id: sessionId },
        json: { ...dayHere(), date: proposal.date, ...destinationIn(data), ...shownTimesIn(data), note: String(data.get("note")) },
      });
      if (response.ok) {
        onClose();
        router.refresh();
        return;
      }
      await problem.report(response, texts.bookFailed);
    } catch {
      problem.fail(texts.bookFailed);
    }
    setSubmitting(false);
  }

  return (
    <form aria-label={texts.book} onSubmit={book} onChange={showOverlapsOfTimes} className="flex flex-wrap items-end gap-2">
      <DestinationFields projects={projects} remembered={proposal} problem={problem} texts={hourTexts} />
      <TimesAndNoteFields suggested={{ times: proposal, note: proposal.note ?? "" }} problem={problem} texts={hourTexts} />
      <Overlaps overlaps={overlaps} checkFailed={checkFailed} texts={texts} />
      {problem.formError}
      <button type="submit" disabled={submitting || checking} className={buttonClass}>
        {texts.saveHour}
      </button>
      <button type="button" disabled={submitting} onClick={onClose} className={buttonClass}>
        {texts.cancel}
      </button>
    </form>
  );
}

export function AgentSessionBooking({
  sessionId,
  date,
  booking,
  description,
  projects,
  texts,
  hourTexts,
}: {
  sessionId: string;
  date: string;
  booking: Booking | null;
  description: string;
  projects: ProjectOption[];
  texts: AgentSessionTexts;
  hourTexts: CalendarTexts;
}) {
  const problem = useFormProblem(fieldNames);
  const [proposing, setProposing] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);

  async function propose() {
    setProposing(true);
    problem.clear();
    try {
      const answer = await proposedHour(sessionId, date);
      if (answer.proposal) setProposal(answer.proposal);
      else await problem.report(answer.refusal, texts.proposeFailed);
    } catch {
      problem.fail(texts.proposeFailed);
    }
    setProposing(false);
  }

  if (booking) return <BookedHour booking={booking} texts={texts} />;
  if (proposal) return <BookingForm sessionId={sessionId} proposal={proposal} projects={projects} texts={texts} hourTexts={hourTexts} onClose={() => setProposal(null)} />;
  return (
    <>
      <button type="button" disabled={proposing} onClick={propose} aria-label={`${texts.book}: ${description}`} className={`${buttonClass} self-start`}>
        {texts.book}
      </button>
      {problem.formError}
    </>
  );
}
