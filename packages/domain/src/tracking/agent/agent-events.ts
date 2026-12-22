import { agentEvents, and, asMachine, asMemberUser, eq, isNull, machines, type AgentEventKind, type AgentPlaceKind, type Database } from "@huygen/db";
import { hashOfToken } from "../../identity/invitations";
import { rejectInvalid } from "../../invalid-input";

export interface AgentPlace {
  kind: AgentPlaceKind;
  id: string;
  name: string;
}

export interface AgentEvent {
  agent: string;
  sessionId: string;
  kind: AgentEventKind;
  at: Date;
  place: AgentPlace;
  branch: string | null;
}

export interface ReportingMachine {
  id: string;
  userId: string;
}

export class UnknownMachineToken extends Error {
  constructor() {
    super("Huygen does not know this token, or its machine was revoked.");
  }
}

const trustedClockDifferenceMilliseconds = 5 * 60 * 1000;
const maxNameLength = 200;
const maxPlaceLength = 500;

export async function machineOfToken(database: Database, token: string): Promise<ReportingMachine> {
  const tokenHash = hashOfToken(token);
  const [machine] = await asMachine(database, tokenHash, (transaction) =>
    transaction.select({ id: machines.id, userId: machines.userId }).from(machines).where(eq(machines.tokenHash, tokenHash)),
  );
  if (!machine) throw new UnknownMachineToken();
  return machine;
}

function isOneLine(text: string, maxLength: number) {
  return text.trim() !== "" && text.length <= maxLength && !/\p{Cc}/u.test(text);
}

function isStorableTime(at: Date) {
  return at.getUTCFullYear() >= 1970 && at.getUTCFullYear() <= 9999;
}

function refuseInvalid({ agent, sessionId, at, place, branch }: AgentEvent) {
  rejectInvalid<keyof AgentEvent>({
    agent: isOneLine(agent, maxNameLength) ? undefined : `Give the agent in 1 to ${maxNameLength} characters on one line.`,
    sessionId: isOneLine(sessionId, maxNameLength) ? undefined : `Give the session id in 1 to ${maxNameLength} characters on one line.`,
    at: isStorableTime(at) ? undefined : "Give the time on the machine, from 1970 up to and including 9999.",
    place:
      isOneLine(place.id, maxPlaceLength) && isOneLine(place.name, maxPlaceLength)
        ? undefined
        : `Give the id and the name of the place in 1 to ${maxPlaceLength} characters on one line.`,
    branch: branch === null || isOneLine(branch, maxPlaceLength) ? undefined : `Give the branch in 1 to ${maxPlaceLength} characters on one line, or null.`,
  });
}

function countedTime(reportedAt: Date, receivedAt: Date) {
  return Math.abs(reportedAt.getTime() - receivedAt.getTime()) <= trustedClockDifferenceMilliseconds ? reportedAt : receivedAt;
}

export async function reportAgentEvent(database: Database, machine: ReportingMachine, event: AgentEvent, receivedAt = new Date()): Promise<void> {
  refuseInvalid(event);
  await asMemberUser(database, machine.userId, async (transaction) => {
    const [reporting] = await transaction
      .update(machines)
      .set({ lastReportedAt: receivedAt })
      .where(and(eq(machines.userId, machine.userId), eq(machines.id, machine.id), isNull(machines.revokedAt)))
      .returning({ id: machines.id });
    if (!reporting) throw new UnknownMachineToken();
    await transaction
      .insert(agentEvents)
      .values({
        userId: machine.userId,
        machineId: machine.id,
        agent: event.agent,
        sessionId: event.sessionId,
        kind: event.kind,
        reportedAt: event.at,
        occurredAt: countedTime(event.at, receivedAt),
        placeKind: event.place.kind,
        placeId: event.place.id,
        placeName: event.place.name,
        branch: event.branch,
      })
      .onConflictDoNothing();
  });
}
