import { agentSessionBookings, and, eq, gte, lte, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { selectTimeEntries, type TimeEntry } from "../time-entry";
import { idOf, sessionKeyOf } from "./session-id";

export interface SessionBooking {
  timeEntry: TimeEntry | null;
}

export type SessionBookings = Map<string, SessionBooking>;

interface SessionDay {
  id: string;
  date: string;
}

export class AgentSessionAlreadyBooked extends Error {
  constructor() {
    super("This session is already booked on this day. Delete its hour to book it again.");
  }
}

function keyOfDay({ id, date }: SessionDay) {
  return `${date} ${id}`;
}

export function bookingOn(sessionDay: SessionDay, bookings: SessionBookings): SessionBooking | null {
  return bookings.get(keyOfDay(sessionDay)) ?? null;
}

export async function sessionBookingsOf(transaction: Transaction, actor: Actor, { from, to }: { from: string; to: string }): Promise<SessionBookings> {
  const booked = await transaction
    .select()
    .from(agentSessionBookings)
    .where(and(eq(agentSessionBookings.userId, actor.userId), gte(agentSessionBookings.date, from), lte(agentSessionBookings.date, to)));
  const here = booked.filter(({ workspaceId }) => workspaceId === actor.workspaceId);
  const entries = await selectTimeEntries(transaction, actor, { entryIds: here.map(({ timeEntryId }) => timeEntryId) });
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  return new Map(booked.map(({ date, timeEntryId, ...session }) => [keyOfDay({ id: idOf(session), date }), { timeEntry: entryById.get(timeEntryId) ?? null }]));
}

export async function rememberBooking(transaction: Transaction, { userId, workspaceId }: Actor, { id, date }: SessionDay, timeEntryId: string) {
  const remembered = await transaction
    .insert(agentSessionBookings)
    .values({ userId, workspaceId, ...sessionKeyOf(id), date, timeEntryId })
    .onConflictDoNothing()
    .returning({ date: agentSessionBookings.date });
  if (remembered.length === 0) throw new AgentSessionAlreadyBooked();
}

export async function forgetBookingsOfSession(transaction: Transaction, { userId }: Pick<Actor, "userId">, id: string) {
  const { machineId, agent, sessionId } = sessionKeyOf(id);
  await transaction
    .delete(agentSessionBookings)
    .where(
      and(
        eq(agentSessionBookings.userId, userId),
        eq(agentSessionBookings.machineId, machineId),
        eq(agentSessionBookings.agent, agent),
        eq(agentSessionBookings.sessionId, sessionId),
      ),
    );
}
