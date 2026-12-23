import type { SessionStretches } from "../agent/agent-sessions";
import { groupedBy } from "../agent/grouped-by";
import type { WorkStretch } from "../agent/work-stretches";
import { isSamePlace } from "./activity-choices";
import type { ActivityMoment } from "./activity-source";

const roomAroundStretch = 60 * 1000;

export function earliestEndCovering(moment: Date) {
  return new Date(moment.getTime() - roomAroundStretch);
}

export interface SessionMoment {
  sessionId: string;
  stretch: WorkStretch;
  moment: ActivityMoment;
}

function isDuring({ at, places }: ActivityMoment, { startsAt, endsAt, place }: WorkStretch, room: number) {
  const isInTime = at.getTime() >= startsAt.getTime() - room && at.getTime() <= endsAt.getTime() + room;
  return isInTime && isSamePlace(places[0], place);
}

function stretchOf(moment: ActivityMoment, stretches: WorkStretch[]) {
  return stretches.find((stretch) => isDuring(moment, stretch, 0)) ?? stretches.find((stretch) => isDuring(moment, stretch, roomAroundStretch));
}

function sessionMomentsOf(moment: ActivityMoment, sessions: SessionStretches[]): SessionMoment[] {
  if (moment.source !== "github") return [];
  return sessions.flatMap(({ sessionId, stretches }) => {
    const stretch = stretchOf(moment, stretches);
    return stretch ? [{ sessionId, stretch, moment }] : [];
  });
}

export function splitBySessions(moments: ActivityMoment[], sessions: SessionStretches[]) {
  const sessionMoments = moments.flatMap((moment) => sessionMomentsOf(moment, sessions));
  const belongingToSessions = new Set(sessionMoments.map(({ moment }) => moment));
  return { sessionMoments, others: moments.filter((moment) => !belongingToSessions.has(moment)) };
}

export function perSessionAndDay(sessionMoments: SessionMoment[], dayOf: (moment: Date) => string) {
  const dated = sessionMoments.map((sessionMoment) => ({ ...sessionMoment, date: dayOf(sessionMoment.stretch.startsAt) }));
  return [...groupedBy(dated, ({ sessionId, date }) => `${sessionId} ${date}`).values()].map((together) => ({
    sessionId: together[0].sessionId,
    date: together[0].date,
    moments: together.map(({ moment }) => moment),
  }));
}
