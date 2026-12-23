"use client";

import { useEffect, useState } from "react";
import { formatMinutes } from "@huygen/api/format";
import type { AgentSessionTexts } from "@/lib/agent-session-texts";
import { browserClient } from "@/lib/browser-api";
import { timeZoneHere } from "@/lib/local-date";

async function loadAgentTime(from: string, to: string, personId: string | undefined) {
  const query = { from, to, timeZone: timeZoneHere(), ...(personId ? { personId } : {}) };
  const response = await browserClient().v1["agent-time"].$get({ query });
  return response.ok ? (await response.json()).agentTime : null;
}

type AgentTime = NonNullable<Awaited<ReturnType<typeof loadAgentTime>>>[number];

export function AgentTimeOfWeek({
  from,
  to,
  personId,
  showsPeople,
  texts,
}: {
  from: string;
  to: string;
  personId: string | undefined;
  showsPeople: boolean;
  texts: AgentSessionTexts;
}) {
  const [agentTime, setAgentTime] = useState<AgentTime[] | null>([]);

  useEffect(() => {
    let outdated = false;
    loadAgentTime(from, to, personId)
      .catch(() => null)
      .then((loaded) => {
        if (!outdated) setAgentTime(loaded);
      });
    return () => {
      outdated = true;
    };
  }, [from, to, personId]);

  if (!agentTime) {
    return (
      <p role="status" className="text-sm text-stone-600">
        {texts.weekLoadFailed}
      </p>
    );
  }
  if (agentTime.length === 0) return null;
  return (
    <section aria-labelledby="agent-time" className="flex flex-col gap-2">
      <h2 id="agent-time" className="text-lg font-semibold tracking-tight">
        {texts.heading}
      </h2>
      <p className="text-sm text-stone-600">{texts.weekExplanation}</p>
      <div className="overflow-x-auto rounded-md border border-dashed border-stone-300">
        <table aria-labelledby="agent-time" className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-stone-600">
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {texts.project}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {texts.heading}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {agentTime.map(({ person, project, minutes }) => (
              <tr key={`${project?.id ?? ""}/${person.id}`}>
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  {showsPeople && `${person.name}: `}
                  {project ? `${project.name} · ${project.client.name}` : texts.withoutProject}
                </th>
                <td className="px-3 py-2 text-right tabular-nums">{formatMinutes(minutes)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-stone-200 text-stone-600">
              <th scope="row" className="px-3 py-2 text-left font-medium">
                {texts.total}
              </th>
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-stone-900">{formatMinutes(agentTime.reduce((sum, { minutes }) => sum + minutes, 0))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
