import type { SessionStretches } from "../agent/agent-sessions";
import { groupedBy } from "../agent/grouped-by";
import type { WorkStretch } from "../agent/work-stretches";
import { isSamePlace } from "./activity-choices";
import type { ActivityMoment } from "./activity-source";

export const roomAroundStretch = 60 * 1000;

export interface MomentAtSession {
  sessionId: string;
  stretch: WorkStretch;
  moment: ActivityMoment;
}

function isDuring({ at, places }: ActivityMoment, { startsAt, endsAt, place }: WorkStretch) {
  const isInTime = at.getTime() >= startsAt.getTime() - roomAroundStretch && at.getTime() <= endsAt.getTime() + roomAroundStretch;
  return isInTime && isSamePlace(places[0], place);
}

function atSessionsOf(moment: ActivityMoment, sessions: SessionStretches[]): MomentAtSession[] {
  if (moment.source !== "github") return [];
  return sessions.flatMap(({ sessionId, stretches }) => {
    const stretch = stretches.find((candidate) => isDuring(moment, candidate));
    return stretch ? [{ sessionId, stretch, moment }] : [];
  });
}

export function splitBySessions(moments: ActivityMoment[], sessions: SessionStretches[]) {
  const atSessions = moments.flatMap((moment) => atSessionsOf(moment, sessions));
  const belongingToSessions = new Set(atSessions.map(({ moment }) => moment));
  return { atSessions, others: moments.filter((moment) => !belongingToSessions.has(moment)) };
}

export function perSessionAndDay(atSessions: MomentAtSession[], dayOf: (moment: Date) => string) {
  const dated = atSessions.map((atSession) => ({ ...atSession, date: dayOf(atSession.stretch.startsAt) }));
  return [...groupedBy(dated, ({ sessionId, date }) => `${sessionId} ${date}`).values()].map((together) => ({
    sessionId: together[0].sessionId,
    date: together[0].date,
    moments: together.map(({ moment }) => moment),
  }));
}
