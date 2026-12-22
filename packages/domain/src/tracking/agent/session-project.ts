import { agentEvents, and, eq, projects, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { rejectInvalid } from "../../invalid-input";
import { isSamePlace, rememberPlace, type PlaceChoice, type PlaceKey } from "../activity/activity-choices";
import { isUuid } from "../project";
import { asUser, type Destination } from "../suggestion";
import { rejectUnavailableTask, unavailableTask } from "../time-entry";
import type { AgentPlace } from "./agent-events";
import { AgentSessionNotFound, eventsOfSession } from "./agent-sessions";

export interface PlaceOfAgentSession {
  id: string;
  place: PlaceKey;
}

export interface ProjectOfAgentSession extends PlaceOfAgentSession {
  projectId: string;
  taskId?: string | null | undefined;
}

async function placeOfSession(transaction: Transaction, actor: Actor, { id, place }: PlaceOfAgentSession): Promise<AgentPlace> {
  const places = await transaction
    .selectDistinct({ kind: agentEvents.placeKind, id: agentEvents.placeId, name: agentEvents.placeName })
    .from(agentEvents)
    .where(eventsOfSession(actor, id));
  if (places.length === 0) throw new AgentSessionNotFound();
  const ofSession = places.find((candidate) => isSamePlace(candidate, place));
  rejectInvalid<keyof PlaceOfAgentSession>({ place: ofSession ? undefined : "Choose a place of this session." });
  return ofSession!;
}

async function isProjectOf(transaction: Transaction, workspaceId: string, projectId: string) {
  if (!isUuid(projectId)) return false;
  const [project] = await transaction
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
    .for("key share");
  return project !== undefined;
}

async function availableDestination(transaction: Transaction, { workspaceId }: Actor, { projectId, taskId }: ProjectOfAgentSession): Promise<Destination> {
  const destination = { projectId, taskId: taskId || null };
  rejectInvalid<keyof ProjectOfAgentSession>({
    projectId: (await isProjectOf(transaction, workspaceId, projectId)) ? undefined : "Choose a project.",
    taskId: destination.taskId === null || isUuid(destination.taskId) ? undefined : unavailableTask,
  });
  await rejectUnavailableTask(transaction, workspaceId, destination);
  return destination;
}

function rememberPlaceOfSession(database: Database, actor: Actor, chosen: PlaceOfAgentSession, choiceIn: (transaction: Transaction) => Promise<PlaceChoice>) {
  return asUser(database, actor, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    const place = await placeOfSession(transaction, actor, chosen);
    await rememberPlace(transaction, actor, place, await choiceIn(transaction));
  });
}

export function chooseProjectFromAgentSession(database: Database, actor: Actor, input: ProjectOfAgentSession): Promise<void> {
  return rememberPlaceOfSession(database, actor, input, (transaction) => availableDestination(transaction, actor, input));
}

export function neverSuggestPlaceOfAgentSession(database: Database, actor: Actor, input: PlaceOfAgentSession): Promise<void> {
  return rememberPlaceOfSession(database, actor, input, async () => "never suggested");
}
