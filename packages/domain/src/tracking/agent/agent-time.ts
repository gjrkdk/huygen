import { and, clients, enterMemberUser, eq, inArray, inWorkspace, members, projects, users, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseUnlessAdmin } from "../../identity/admins-only";
import { activeMembership, activeMembershipsIn, personColumns, shownNameOf, userOfMembership } from "../../identity/person";
import { isAdmin } from "../../identity/roles";
import { rejectInvalid } from "../../invalid-input";
import { periodProblems } from "../../period";
import { destinationOfPlace, placeChoicesOf } from "../activity/activity-choices";
import type { Project } from "../project";
import { rangeOfPeriod, startsWithin, timeZoneProblem, type TimeRange } from "../suggestion";
import type { Person, PersonFilter } from "../time-entry";
import { chosenProblems, type TimeSummaryFilter } from "../time-overview";
import { agentMinutesOf, isShownWith, sessionsPromptedWithin } from "./agent-sessions";
import { groupedBy } from "./grouped-by";
import { workStretchesOf } from "./work-stretches";

export interface AgentTimeFilter extends TimeSummaryFilter, PersonFilter {
  timeZone: string;
}

export interface AgentTime {
  person: Person;
  project: Pick<Project, "id" | "name" | "client"> | null;
  minutes: number;
}

const timeZoneForOthers = "UTC";

interface MinutesOnProject {
  projectId: string | null;
  minutes: number;
}

async function peopleInReachOf(transaction: Transaction, actor: Actor, { personId }: PersonFilter): Promise<Person[]> {
  const only = personId ?? (isAdmin(actor) ? undefined : actor.userId);
  const rows = await transaction
    .select({ id: members.userId, ...personColumns })
    .from(members)
    .innerJoin(users, userOfMembership)
    .where(only === undefined ? activeMembershipsIn(actor.workspaceId) : activeMembership(actor.workspaceId, only));
  return rows.map((row) => ({ id: row.id, name: shownNameOf(row) }));
}

async function minutesPerProjectOf(transaction: Transaction, { workspaceId }: Actor, person: Person, range: TimeRange): Promise<MinutesOnProject[]> {
  const sessions = await sessionsPromptedWithin(transaction, { userId: person.id }, range);
  const choices = await placeChoicesOf(transaction, { workspaceId, userId: person.id });
  const stretches = sessions.flatMap(({ events }) => workStretchesOf(events)).filter((stretch) => startsWithin(stretch, range) && isShownWith(choices, stretch));
  const byProject = groupedBy(stretches, ({ place }) => destinationOfPlace(place, choices)?.projectId ?? null);
  return [...byProject].map(([projectId, onProject]) => ({ projectId, minutes: agentMinutesOf(onProject) }));
}

async function namedProjects(transaction: Transaction, { workspaceId }: Actor, ids: string[], { clientId, projectId }: AgentTimeFilter) {
  const rows = await transaction
    .select({ id: projects.id, name: projects.name, client: { id: clients.id, name: clients.name } })
    .from(projects)
    .innerJoin(clients, and(eq(clients.workspaceId, projects.workspaceId), eq(clients.id, projects.clientId)))
    .where(
      and(
        eq(projects.workspaceId, workspaceId),
        inArray(projects.id, ids),
        clientId === undefined ? undefined : eq(clients.id, clientId),
        projectId === undefined ? undefined : eq(projects.id, projectId),
      ),
    );
  return new Map(rows.map((project) => [project.id, project]));
}

function byProjectThenPerson(one: AgentTime, other: AgentTime) {
  if (!one.project || !other.project) return Number(!one.project) - Number(!other.project);
  return (
    one.project.name.localeCompare(other.project.name) ||
    one.project.client.name.localeCompare(other.project.client.name) ||
    one.project.id.localeCompare(other.project.id) ||
    one.person.name.localeCompare(other.person.name) ||
    one.person.id.localeCompare(other.person.id)
  );
}

export async function listAgentTime(database: Database, actor: Actor, filter: AgentTimeFilter): Promise<AgentTime[]> {
  const { personId, from, to, timeZone, clientId, projectId } = filter;
  if (personId !== undefined && personId !== actor.userId) refuseUnlessAdmin(actor, "time");
  rejectInvalid<keyof AgentTimeFilter>({ ...periodProblems(from, to, { required: true }), ...chosenProblems(filter), timeZone: timeZoneProblem(timeZone) });
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const found: (MinutesOnProject & { person: Person })[] = [];
    for (const person of await peopleInReachOf(transaction, actor, { personId })) {
      const isActor = person.id === actor.userId;
      const range = rangeOfPeriod({ from, to }, isActor ? timeZone : timeZoneForOthers);
      await enterMemberUser(transaction, person.id);
      const ofPerson = await minutesPerProjectOf(transaction, actor, person, range);
      found.push(...ofPerson.filter(({ projectId }) => projectId !== null || isActor).map((minutes) => ({ ...minutes, person })));
    }
    await enterMemberUser(transaction, actor.userId);
    const projectIds = found.flatMap(({ projectId }) => projectId ?? []);
    const named = await namedProjects(transaction, actor, projectIds, filter);
    const showsWithoutProject = clientId === undefined && projectId === undefined;
    return found
      .flatMap(({ person, projectId, minutes }) => {
        const project = projectId === null ? null : named.get(projectId);
        return project || (project === null && showsWithoutProject) ? [{ person, project, minutes }] : [];
      })
      .sort(byProjectThenPerson);
  });
}
