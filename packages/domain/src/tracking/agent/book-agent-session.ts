import type { Database, Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { addTimeEntryIn } from "../add-time-entry";
import { localDateOf, localTimeOf } from "../calendar/local-time";
import { elapsedMinutes, minutesInADay, minutesSinceMidnight, roundedDownToFiveMinutes, roundedUpToFiveMinutes, type PlacedInTime } from "../duration";
import {
  asUser,
  changedTimesOf,
  hourOf,
  longestSuggestion,
  overlapsAny,
  sharedDestinationOf,
  timedHoursOf,
  validatedDay,
  type Destination,
  type SuggestionChange,
  type SuggestionDay,
  type TimeSpan,
} from "../suggestion";
import { selectTimeEntries, type TimeEntry } from "../time-entry";
import { agentSessionOnDay, type AgentSessionOnDay, type PlaceOfSession } from "./agent-sessions";
import { AgentSessionAlreadyBooked, rememberBooking } from "./session-bookings";

export interface AgentSessionDay extends SuggestionDay {
  id: string;
}

export interface TimesOfBooking {
  start?: string | undefined;
  end?: string | undefined;
}

export interface AgentSessionBooking extends AgentSessionDay, Omit<SuggestionChange, "projectId"> {
  projectId?: string | undefined;
}

export interface OverlappingHour {
  start: string;
  end: string;
  timeEntry: TimeEntry;
}

export interface ProposedHour extends TimeSpan {
  date: string;
  start: string;
  end: string;
  minutes: number;
  projectId: string | null;
  taskId: string | null;
  note: string | null;
  overlaps: OverlappingHour[];
}

function roundedOutward({ startsAt, endsAt }: TimeSpan): TimeSpan {
  const start = roundedDownToFiveMinutes(startsAt.getTime());
  const end = Math.max(roundedUpToFiveMinutes(endsAt.getTime()), roundedUpToFiveMinutes(start + 1));
  return { startsAt: new Date(start), endsAt: new Date(Math.min(end, start + longestSuggestion)) };
}

function chosenDestinationOf({ projectId, taskId }: PlaceOfSession): Destination | null {
  return projectId === null ? null : { projectId, taskId };
}

function proposalFor(session: AgentSessionOnDay) {
  const destination = sharedDestinationOf(session.places.map(chosenDestinationOf));
  return { ...roundedOutward(session), projectId: destination?.projectId ?? null, taskId: destination?.taskId ?? null, note: null };
}

function onTheNearestSideOfMidnight(start: string, end: string): PlacedInTime {
  const halfwayBetween = (minutesSinceMidnight(start)! + minutesSinceMidnight(end)!) / 2;
  return (minutes) => (minutes < halfwayBetween ? minutes + minutesInADay : minutes);
}

function chosenTimesOf(times: TimesOfBooking, proposed: TimeSpan, { date, timeZone }: SuggestionDay): TimeSpan {
  const start = localTimeOf(proposed.startsAt, timeZone);
  const end = localTimeOf(proposed.endsAt, timeZone);
  if (times.start === start && times.end === end) return proposed;
  const worksPastMidnight = localDateOf(proposed.endsAt, timeZone) !== date;
  return changedTimesOf(times, date, timeZone, worksPastMidnight ? onTheNearestSideOfMidnight(start, end) : undefined) ?? proposed;
}

async function bookableSession(transaction: Transaction, actor: Actor, { id, ...day }: AgentSessionDay) {
  const session = await agentSessionOnDay(transaction, actor, id, day);
  if (session.booking) throw new AgentSessionAlreadyBooked();
  return session;
}

async function overlapsOf(transaction: Transaction, actor: Actor, span: TimeSpan, timeZone: string): Promise<OverlappingHour[]> {
  const hours = await timedHoursOf(transaction, actor, { from: span.startsAt, to: span.endsAt });
  const overlapping = new Map(hours.filter((hour) => overlapsAny(span, [hour])).map((hour) => [hour.id, hour]));
  const entries = await selectTimeEntries(transaction, actor, { entryIds: [...overlapping.keys()] });
  return entries
    .map((timeEntry) => ({ timeEntry, hour: overlapping.get(timeEntry.id)! }))
    .sort((one, other) => one.hour.startsAt.getTime() - other.hour.startsAt.getTime())
    .map(({ timeEntry, hour }) => ({ start: localTimeOf(hour.startsAt, timeZone), end: localTimeOf(hour.endsAt, timeZone), timeEntry }));
}

export async function proposeHourOfAgentSession(database: Database, actor: Actor, { id, start, end, ...asked }: AgentSessionDay & TimesOfBooking): Promise<ProposedHour> {
  const { date, timeZone } = validatedDay(asked);
  return asUser(database, actor, async (transaction) => {
    const proposal = proposalFor(await bookableSession(transaction, actor, { id, date, timeZone }));
    const { startsAt, endsAt } = chosenTimesOf({ start, end }, proposal, { date, timeZone });
    return {
      ...proposal,
      date: localDateOf(startsAt, timeZone),
      start: localTimeOf(startsAt, timeZone),
      end: localTimeOf(endsAt, timeZone),
      startsAt,
      endsAt,
      minutes: elapsedMinutes(startsAt, endsAt),
      overlaps: await overlapsOf(transaction, actor, { startsAt, endsAt }, timeZone),
    };
  });
}

const noProject = "";

function destinationOfBooking({ projectId, taskId }: Pick<AgentSessionBooking, "projectId" | "taskId">, proposed: Pick<ProposedHour, "projectId" | "taskId">) {
  if (projectId !== undefined) return { projectId, taskId };
  return { projectId: proposed.projectId ?? noProject, taskId: taskId === undefined ? proposed.taskId : taskId };
}

export async function bookAgentSession(database: Database, actor: Actor, { id, projectId, taskId, start, end, note, ...asked }: AgentSessionBooking): Promise<TimeEntry> {
  const { date, timeZone } = validatedDay(asked);
  return asUser(database, actor, async (transaction) => {
    const proposal = proposalFor(await bookableSession(transaction, actor, { id, date, timeZone }));
    const destination = destinationOfBooking({ projectId, taskId }, proposal);
    const { startsAt, endsAt } = chosenTimesOf({ start, end }, proposal, { date, timeZone });
    const { hour, origin } = hourOf({ source: "agent", date: localDateOf(startsAt, timeZone), startsAt, endsAt, note: proposal.note }, { ...destination, note }, timeZone);
    const entry = await addTimeEntryIn(transaction, actor, hour, origin);
    await rememberBooking(transaction, actor, { id, date }, entry.id);
    return entry;
  });
}
