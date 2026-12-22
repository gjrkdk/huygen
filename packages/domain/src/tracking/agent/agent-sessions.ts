import { agentEvents, and, asMemberUser, eq, gte, lt, machines, type Database } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { isUuid } from "../project";
import { overlapsAny, rangeOf, startsWithin, validatedDay, type SuggestionDay, type TimeRange } from "../suggestion";
import { workStretchesOf, type SessionEvent, type WorkStretch } from "./work-stretches";

interface ShownTimes {
  start: string;
  end: string;
  startsAt: Date;
  endsAt: Date;
}

export interface ShownStretch extends WorkStretch, ShownTimes {}

export interface AgentSessionOnDay extends ShownTimes {
  id: string;
  agent: string;
  machine: { id: string; name: string };
  minutes: number;
  prompts: number;
  endedWithoutStop: boolean;
  stretches: ShownStretch[];
}

export interface AgentDay {
  date: string;
  minutes: number;
  sideBySide: boolean;
  sessions: AgentSessionOnDay[];
}

type SessionOwner = Pick<Actor, "userId">;

interface SessionKey {
  machineId: string;
  agent: string;
  sessionId: string;
}

interface Session {
  id: string;
  agent: string;
  machine: { id: string; name: string };
  events: SessionEvent[];
}

export class AgentSessionNotFound extends Error {
  constructor() {
    super("You have no such agent session.");
  }
}

function idOf({ machineId, agent, sessionId }: SessionKey) {
  return Buffer.from(JSON.stringify([machineId, agent, sessionId])).toString("base64url");
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sessionKeyOf(id: string): SessionKey {
  const parts = parsedJson(Buffer.from(id, "base64url").toString());
  if (!Array.isArray(parts) || parts.length !== 3 || !parts.every((part) => typeof part === "string" && !part.includes("\0"))) throw new AgentSessionNotFound();
  const [machineId, agent, sessionId] = parts as [string, string, string];
  if (!isUuid(machineId)) throw new AgentSessionNotFound();
  return { machineId, agent, sessionId };
}

function groupedBy<Item>(items: Item[], keyOf: (item: Item) => string) {
  const groups = new Map<string, [Item, ...Item[]]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

async function sessionsPromptedWithin(database: Database, { userId }: SessionOwner, { from, to }: TimeRange): Promise<Session[]> {
  const rows = await asMemberUser(database, userId, (transaction) => {
    const prompted = transaction
      .selectDistinct({ machineId: agentEvents.machineId, agent: agentEvents.agent, sessionId: agentEvents.sessionId })
      .from(agentEvents)
      .where(and(eq(agentEvents.userId, userId), eq(agentEvents.kind, "prompt"), gte(agentEvents.occurredAt, from), lt(agentEvents.occurredAt, to)))
      .as("prompted");
    return transaction
      .select({ event: agentEvents, machineName: machines.name })
      .from(agentEvents)
      .innerJoin(prompted, and(eq(prompted.machineId, agentEvents.machineId), eq(prompted.agent, agentEvents.agent), eq(prompted.sessionId, agentEvents.sessionId)))
      .innerJoin(machines, and(eq(machines.userId, agentEvents.userId), eq(machines.id, agentEvents.machineId)))
      .where(eq(agentEvents.userId, userId));
  });
  return [...groupedBy(rows, ({ event }) => idOf(event))].map(([id, reported]) => {
    const [{ event, machineName }] = reported;
    return {
      id,
      agent: event.agent,
      machine: { id: event.machineId, name: machineName },
      events: reported.map(({ event: { kind, occurredAt, placeKind, placeId, placeName, branch } }) => ({
        kind,
        at: occurredAt,
        place: { kind: placeKind, id: placeId, name: placeName },
        branch,
      })),
    };
  });
}

function timesOf(startsAt: Date, endsAt: Date, timeZone: string): ShownTimes {
  return { start: localTimeOf(startsAt, timeZone), end: localTimeOf(endsAt, timeZone), startsAt, endsAt };
}

function agentMinutesOf(stretches: WorkStretch[]) {
  const milliseconds = stretches.reduce((sum, { startsAt, endsAt }) => sum + endsAt.getTime() - startsAt.getTime(), 0);
  return Math.round(milliseconds / 60_000);
}

function onDay({ id, agent, machine }: Session, stretches: [WorkStretch, ...WorkStretch[]], timeZone: string): AgentSessionOnDay {
  return {
    id,
    agent,
    machine,
    ...timesOf(stretches[0].startsAt, stretches.at(-1)!.endsAt, timeZone),
    minutes: agentMinutesOf(stretches),
    prompts: stretches.reduce((sum, { prompts }) => sum + prompts, 0),
    endedWithoutStop: stretches.some(({ endedWithoutStop }) => endedWithoutStop),
    stretches: stretches.map((stretch) => ({ ...stretch, ...timesOf(stretch.startsAt, stretch.endsAt, timeZone) })),
  };
}

function ranSideBySide(sessions: AgentSessionOnDay[]) {
  return sessions.some(({ stretches }, index) => {
    const others = sessions.slice(index + 1).flatMap((other) => other.stretches);
    return stretches.some((stretch) => overlapsAny(stretch, others));
  });
}

export async function listAgentSessions(database: Database, owner: SessionOwner, asked: SuggestionDay): Promise<AgentDay[]> {
  const day = validatedDay(asked);
  const range = rangeOf(day);
  const stored = await sessionsPromptedWithin(database, owner, range);
  const sessionsOnDays = stored.flatMap((session) => {
    const stretches = workStretchesOf(session.events).filter((stretch) => startsWithin(stretch, range));
    return [...groupedBy(stretches, ({ startsAt }) => localDateOf(startsAt, day.timeZone))].map(([date, onDate]) => ({ date, session: onDay(session, onDate, day.timeZone) }));
  });
  return [...groupedBy(sessionsOnDays, ({ date }) => date)]
    .sort(([one], [other]) => other.localeCompare(one))
    .map(([date, onDate]) => {
      const sessions = onDate.map(({ session }) => session).sort((one, other) => one.startsAt.getTime() - other.startsAt.getTime() || one.id.localeCompare(other.id));
      return { date, minutes: sessions.reduce((sum, { minutes }) => sum + minutes, 0), sideBySide: ranSideBySide(sessions), sessions };
    });
}

export async function deleteAgentSession(database: Database, owner: SessionOwner, id: string): Promise<void> {
  const { machineId, agent, sessionId } = sessionKeyOf(id);
  const deleted = await asMemberUser(database, owner.userId, (transaction) =>
    transaction
      .delete(agentEvents)
      .where(and(eq(agentEvents.userId, owner.userId), eq(agentEvents.machineId, machineId), eq(agentEvents.agent, agent), eq(agentEvents.sessionId, sessionId)))
      .returning({ kind: agentEvents.kind }),
  );
  if (deleted.length === 0) throw new AgentSessionNotFound();
}
