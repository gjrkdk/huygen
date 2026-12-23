"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { AgentDay } from "@/lib/agent-days";
import type { AgentSessionTexts } from "@/lib/agent-session-texts";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import type { SessionMoments } from "@/lib/suggestions";
import { ActivityMoments } from "./activity-moments";
import { AgentSessionBooking } from "./agent-session-booking";
import { AgentSessionPlace, type PlaceTexts } from "./agent-session-place";
import type { ProjectOption } from "./project-option";

type Session = AgentDay["sessions"][number];

const noFields: readonly never[] = [];

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

function whereaboutsOf({ stretches }: Session, texts: AgentSessionTexts) {
  return [...new Set(stretches.map(({ place, branch }) => (branch === null ? place.name : `${place.name}, ${texts.branch} ${branch}`)))];
}

function DeleteSession({ id, description, texts }: { id: string; description: string; texts: AgentSessionTexts }) {
  const router = useRouter();
  const problem = useFormProblem(noFields);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    problem.clear();
    try {
      const response = await browserClient().v1["agent-sessions"][":id"].$delete({ param: { id } });
      if (response.ok) router.refresh();
      else await problem.report(response, texts.deleteFailed);
    } catch {
      problem.fail(texts.deleteFailed);
    } finally {
      setDeleting(false);
    }
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} aria-label={`${texts.delete}: ${description}`} className={`${buttonClass} self-start`}>
        {texts.delete}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-stone-600">{texts.deleteExplanation}</p>
      {problem.formError}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={deleting}
          onClick={remove}
          className="rounded-md bg-red-700 px-2 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
        >
          {texts.deleteForGood}
        </button>
        <button type="button" disabled={deleting} onClick={() => setConfirming(false)} className={buttonClass}>
          {texts.keep}
        </button>
      </div>
    </div>
  );
}

function SessionItem({ date, session, moments, projects, placeTexts }: { date: string; session: Session; moments: SessionMoments["moments"]; projects: ProjectOption[]; placeTexts: PlaceTexts }) {
  const texts = placeTexts.agent;
  const whereabouts = whereaboutsOf(session, texts);
  const description = [...whereabouts, `${session.start} ${texts.to} ${session.end}`].join(", ");
  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 break-words">
          {whereabouts.map((place) => (
            <span key={place} className="block font-medium">
              {place}
            </span>
          ))}
          <span className="block text-stone-600">
            {session.agent} {texts.on} {session.machine.name}
          </span>
          <span className="block text-stone-600">
            {session.start} {texts.to} {session.end}, {session.prompts} {session.prompts === 1 ? texts.prompt : texts.prompts}
          </span>
          {session.endedWithoutStop && <span className="block text-stone-500">{texts.endedWithoutStop}</span>}
        </span>
        <span className="font-medium tabular-nums">{formatMinutes(session.minutes)}</span>
      </div>
      <ul aria-label={texts.places} className="flex flex-col gap-3">
        {session.places.map((place) => (
          <AgentSessionPlace key={`${place.kind}-${place.id}`} sessionId={session.id} place={place} projects={projects} texts={placeTexts} />
        ))}
      </ul>
      {moments.length > 0 && (
        <div className="flex flex-col gap-1 text-stone-600">
          <p>{texts.atGitHub}</p>
          <ActivityMoments label={texts.atGitHub} moments={moments} texts={placeTexts.activity} />
        </div>
      )}
      <AgentSessionBooking
        sessionId={session.id}
        date={date}
        booking={session.booking}
        description={description}
        projects={projects}
        texts={texts}
        hourTexts={placeTexts.hour}
      />
      <DeleteSession id={session.id} description={description} texts={texts} />
    </li>
  );
}

export function AgentSessions({
  day,
  sessionMoments,
  projects,
  placeTexts,
}: {
  day: AgentDay;
  sessionMoments: SessionMoments[];
  projects: ProjectOption[];
  placeTexts: PlaceTexts;
}) {
  const texts = placeTexts.agent;
  const headingId = `agent-time-${day.date}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4 text-sm text-stone-600">
        <h3 id={headingId} className="font-medium">
          {texts.heading}
        </h3>
        <span className="tabular-nums">
          {texts.total} {formatMinutes(day.minutes)}
        </span>
      </div>
      {day.sideBySide && <p className="text-sm text-stone-600">{texts.sideBySide}</p>}
      <ul className="divide-y divide-stone-200 rounded-md border border-dashed border-stone-300">
        {day.sessions.map((session) => (
          <SessionItem
            key={session.id}
            date={day.date}
            session={session}
            moments={sessionMoments.find(({ sessionId }) => sessionId === session.id)?.moments ?? []}
            projects={projects}
            placeTexts={placeTexts}
          />
        ))}
      </ul>
    </section>
  );
}
