import { agentEvents, and, asMemberUser, eq, gte, lt, machines, type Database, type SQL, type Transaction } from "@huygen/db";
import { addDays } from "../../calendar-date";
import type { Actor } from "../../identity/identity";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { destinationOfPlace, placeChoicesOf, placeKeyOf, type PlaceChoices } from "../activity/activity-choices";
import { asUser, overlapsAny, rangeOf, startsWithin, suggestedDaysBefore, validatedDay, type SuggestionDay, type TimeRange } from "../suggestion";
import type { AgentPlace } from "./agent-events";
import { groupedBy } from "./grouped-by";
import { bookingOn, forgetBookingsOfSession, sessionBookingsOf, type SessionBooking } from "./session-bookings";
import { AgentSessionNotFound, idOf, sessionKeyOf } from "./session-id";
import { workStretchesOf, type SessionEvent, type WorkStretch } from "./work-stretches";

interface ShownTimes {
  start: string;
  end: string;
  startsAt: Date;
  endsAt: Date;
}

export interface ShownStretch extends WorkStretch, ShownTimes {}

export interface PlaceOfSession extends AgentPlace {
  projectId: string | null;
  taskId: string | null;
}

export interface AgentSessionOnDay extends ShownTimes {
  id: string;
  agent: string;
  machine: { id: string; name: string };
  minutes: number;
  prompts: number;
  endedWithoutStop: boolean;
  places: PlaceOfSession[];
  stretches: ShownStretch[];
  booking: SessionBooking | null;
}

export interface AgentDay {
  date: string;
  minutes: number;
  sideBySide: boolean;
  sessions: AgentSessionOnDay[];
}

type SessionOwner = Pick<Actor, "userId">;

interface Session {
  id: string;
  agent: string;
  machine: { id: string; name: string };
  events: SessionEvent[];
}

export interface SessionStretches {
  sessionId: string;
  stretches: WorkStretch[];
}

export function eventsOfSession({ userId }: SessionOwner, id: string) {
  const { machineId, agent, sessionId } = sessionKeyOf(id);
  return and(eq(agentEvents.userId, userId), eq(agentEvents.machineId, machineId), eq(agentEvents.agent, agent), eq(agentEvents.sessionId, sessionId))!;
}

async function sessionsWithEvent(transaction: Transaction, { userId }: SessionOwner, ...conditions: SQL[]): Promise<Session[]> {
  const found = transaction
    .selectDistinct({ machineId: agentEvents.machineId, agent: agentEvents.agent, sessionId: agentEvents.sessionId })
    .from(agentEvents)
    .where(and(eq(agentEvents.userId, userId), ...conditions))
    .as("found");
  const rows = await transaction
    .select({ event: agentEvents, machineName: machines.name })
    .from(agentEvents)
    .innerJoin(found, and(eq(found.machineId, agentEvents.machineId), eq(found.agent, agentEvents.agent), eq(found.sessionId, agentEvents.sessionId)))
    .innerJoin(machines, and(eq(machines.userId, agentEvents.userId), eq(machines.id, agentEvents.machineId)))
    .where(eq(agentEvents.userId, userId));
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

function sessionsPromptedWithin(transaction: Transaction, owner: SessionOwner, { from, to }: TimeRange) {
  return sessionsWithEvent(transaction, owner, eq(agentEvents.kind, "prompt"), gte(agentEvents.occurredAt, from), lt(agentEvents.occurredAt, to));
}

export async function sessionStretchesEndingFrom(database: Database, owner: SessionOwner, from: Date): Promise<SessionStretches[]> {
  const sessions = await asMemberUser(database, owner.userId, (transaction) => sessionsWithEvent(transaction, owner, gte(agentEvents.occurredAt, from)));
  return sessions.map(({ id, events }) => ({ sessionId: id, stretches: workStretchesOf(events).filter(({ endsAt }) => endsAt >= from) }));
}

function timesOf(startsAt: Date, endsAt: Date, timeZone: string): ShownTimes {
  return { start: localTimeOf(startsAt, timeZone), end: localTimeOf(endsAt, timeZone), startsAt, endsAt };
}

function agentMinutesOf(stretches: WorkStretch[]) {
  const milliseconds = stretches.reduce((sum, { startsAt, endsAt }) => sum + endsAt.getTime() - startsAt.getTime(), 0);
  return Math.round(milliseconds / 60_000);
}

function placesOf(stretches: WorkStretch[], choices: PlaceChoices): PlaceOfSession[] {
  return [...groupedBy(stretches, ({ place }) => placeKeyOf(place)).values()].map(([{ place }]) => ({
    ...place,
    ...(destinationOfPlace(place, choices) ?? { projectId: null, taskId: null }),
  }));
}

function onDay({ id, agent, machine }: Session, stretches: [WorkStretch, ...WorkStretch[]], choices: PlaceChoices, timeZone: string): Omit<AgentSessionOnDay, "booking"> {
  return {
    id,
    agent,
    machine,
    ...timesOf(stretches[0].startsAt, stretches.at(-1)!.endsAt, timeZone),
    minutes: agentMinutesOf(stretches),
    prompts: stretches.reduce((sum, { prompts }) => sum + prompts, 0),
    endedWithoutStop: stretches.some(({ endedWithoutStop }) => endedWithoutStop),
    places: placesOf(stretches, choices),
    stretches: stretches.map((stretch) => ({ ...stretch, ...timesOf(stretch.startsAt, stretch.endsAt, timeZone) })),
  };
}

function ranSideBySide(sessions: AgentSessionOnDay[]) {
  return sessions.some(({ stretches }, index) => {
    const others = sessions.slice(index + 1).flatMap((other) => other.stretches);
    return stretches.some((stretch) => overlapsAny(stretch, others));
  });
}

async function shownOnTheirDays(transaction: Transaction, actor: Actor, stored: Session[], day: SuggestionDay, daysBefore = suggestedDaysBefore) {
  const range = rangeOf(day, daysBefore);
  const choices = await placeChoicesOf(transaction, actor);
  const bookings = await sessionBookingsOf(transaction, actor, { from: addDays(day.date, -daysBefore), to: day.date });
  const isShown = ({ place }: WorkStretch) => choices.get(placeKeyOf(place)) !== "never suggested";
  return stored.flatMap((session) => {
    const stretches = workStretchesOf(session.events).filter((stretch) => startsWithin(stretch, range) && isShown(stretch));
    return [...groupedBy(stretches, ({ startsAt }) => localDateOf(startsAt, day.timeZone))].map(([date, onDate]) => ({
      date,
      session: { ...onDay(session, onDate, choices, day.timeZone), booking: bookingOn({ id: session.id, date }, bookings) },
    }));
  });
}

export async function agentSessionOnDay(transaction: Transaction, actor: Actor, id: string, day: SuggestionDay): Promise<AgentSessionOnDay> {
  const stored = await sessionsWithEvent(transaction, actor, eventsOfSession(actor, id));
  const [found] = await shownOnTheirDays(transaction, actor, stored, day, 0);
  if (!found) throw new AgentSessionNotFound();
  return found.session;
}

export async function listAgentSessions(database: Database, actor: Actor, asked: SuggestionDay): Promise<AgentDay[]> {
  const day = validatedDay(asked);
  const sessionsOnDays = await asUser(database, actor, async (transaction) =>
    shownOnTheirDays(transaction, actor, await sessionsPromptedWithin(transaction, actor, rangeOf(day)), day),
  );
  return [...groupedBy(sessionsOnDays, ({ date }) => date)]
    .sort(([one], [other]) => other.localeCompare(one))
    .map(([date, onDate]) => {
      const sessions = onDate.map(({ session }) => session).sort((one, other) => one.startsAt.getTime() - other.startsAt.getTime() || one.id.localeCompare(other.id));
      return { date, minutes: sessions.reduce((sum, { minutes }) => sum + minutes, 0), sideBySide: ranSideBySide(sessions), sessions };
    });
}

export async function deleteAgentSession(database: Database, owner: SessionOwner, id: string): Promise<void> {
  const ofSession = eventsOfSession(owner, id);
  await asMemberUser(database, owner.userId, async (transaction) => {
    const deleted = await transaction.delete(agentEvents).where(ofSession).returning({ kind: agentEvents.kind });
    if (deleted.length === 0) throw new AgentSessionNotFound();
    await forgetBookingsOfSession(transaction, owner, id);
  });
}
