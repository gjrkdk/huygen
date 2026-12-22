"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { ActivityTexts } from "@/lib/activity-texts";
import type { AgentDay } from "@/lib/agent-days";
import type { AgentSessionTexts } from "@/lib/agent-session-texts";
import { browserClient } from "@/lib/browser-api";
import type { CalendarTexts } from "@/lib/calendar-texts";
import { useFormProblem } from "@/lib/form-problem";
import { destinationIn, DestinationFields } from "./destination-fields";
import { NeverSuggestPlace } from "./never-suggest-place";
import type { ProjectOption } from "./project-option";

export type PlaceOfSession = AgentDay["sessions"][number]["places"][number];

export interface PlaceTexts {
  agent: AgentSessionTexts;
  activity: ActivityTexts;
  hour: CalendarTexts;
}

const fieldNames = ["projectId", "taskId"] as const;

const buttonClass = "rounded-md border border-stone-300 px-2 py-1 font-medium hover:bg-stone-100 disabled:opacity-60";

function destinationNameOf({ projectId, taskId }: PlaceOfSession, projects: ProjectOption[]) {
  const project = projects.find(({ id }) => id === projectId);
  if (!project) return null;
  const task = project.tasks.find(({ id }) => id === taskId);
  return task ? `${project.label}, ${task.name}` : project.label;
}

export function AgentSessionPlace({ sessionId, place, projects, texts }: { sessionId: string; place: PlaceOfSession; projects: ProjectOption[]; texts: PlaceTexts }) {
  const router = useRouter();
  const problem = useFormProblem(fieldNames);
  const [choosing, setChoosing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const chosen = destinationNameOf(place, projects);
  const sessionApi = browserClient().v1["agent-sessions"][":id"];
  const placeKey = { kind: place.kind, id: place.id };
  const action = chosen ? texts.agent.changeProject : texts.agent.chooseProject;

  function cancel() {
    problem.clear();
    setChoosing(false);
  }

  async function choose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const destination = destinationIn(new FormData(event.currentTarget));
    setSubmitting(true);
    problem.clear();
    try {
      const response = await sessionApi.project.$put({ param: { id: sessionId }, json: { place: placeKey, ...destination } });
      if (response.ok) {
        setChoosing(false);
        router.refresh();
      } else await problem.report(response, texts.agent.chooseFailed);
    } catch {
      problem.fail(texts.agent.chooseFailed);
    }
    setSubmitting(false);
  }

  async function neverSuggest() {
    const response = await sessionApi["never-suggest"].$post({ param: { id: sessionId }, json: { place: placeKey } });
    if (response.ok) router.refresh();
    return response;
  }

  return (
    <li className="flex flex-col items-start gap-1">
      <span className="text-stone-600">
        {place.name} ({texts.activity.placeKinds[place.kind]}): <span className="font-medium text-stone-900">{chosen ?? texts.agent.noProject}</span>
      </span>
      {choosing ? (
        <form onSubmit={choose} className="flex flex-wrap items-end gap-2 self-stretch">
          <DestinationFields projects={projects} remembered={place} problem={problem} texts={texts.hour} />
          <button type="submit" disabled={submitting} className={buttonClass}>
            {texts.agent.saveProject}
          </button>
          <button type="button" disabled={submitting} onClick={cancel} className={buttonClass}>
            {texts.agent.cancel}
          </button>
          {problem.formError}
        </form>
      ) : (
        <button type="button" onClick={() => setChoosing(true)} aria-label={`${action}: ${place.name}`} className={buttonClass}>
          {action}
        </button>
      )}
      <NeverSuggestPlace place={place} texts={texts.activity} onNeverSuggest={neverSuggest} />
    </li>
  );
}
