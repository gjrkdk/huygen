import {
  activityChoices,
  and,
  asc,
  eq,
  isNull,
  projectTasks,
  sql,
  tasks,
  type Database,
  type Transaction,
} from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { isTaskOnProject, isUnarchivedTask } from "../available-task";
import { asUser, type Destination } from "../suggestion";
import type { ActivityMoment, ActivityPlace } from "./activity-source";

export type PlaceKey = Pick<ActivityPlace, "kind" | "id">;

export type PlaceChoice = Destination | "never suggested";

export type PlaceChoices = Map<string, PlaceChoice>;

type PersonInWorkspace = Pick<Actor, "workspaceId" | "userId">;

function idWithoutCase({ kind, id }: PlaceKey) {
  return kind === "repository" ? id.toLowerCase() : id;
}

export function placeKeyOf(place: PlaceKey) {
  return `${place.kind} ${idWithoutCase(place)}`;
}

export function isSamePlace(one: PlaceKey, other: PlaceKey) {
  return placeKeyOf(one) === placeKeyOf(other);
}

export function choiceFor({ places }: ActivityMoment, choices: PlaceChoices): PlaceChoice | null {
  const chosen = places.find((place) => choices.has(placeKeyOf(place)));
  return chosen ? choices.get(placeKeyOf(chosen))! : null;
}

export function decidingPlacesOf({ places }: ActivityMoment, choices: PlaceChoices): ActivityPlace[] {
  const chosen = places.findIndex((place) => choices.has(placeKeyOf(place)));
  return chosen === -1 ? places : places.slice(0, chosen + 1);
}

function destinationOf(choice: PlaceChoice | null) {
  return choice === "never suggested" ? null : choice;
}

export function destinationFor(moment: ActivityMoment, choices: PlaceChoices): Destination | null {
  return destinationOf(choiceFor(moment, choices));
}

export function destinationOfPlace(place: PlaceKey, choices: PlaceChoices): Destination | null {
  return destinationOf(choices.get(placeKeyOf(place)) ?? null);
}

function choicesOf({ workspaceId, userId }: PersonInWorkspace) {
  return and(eq(activityChoices.workspaceId, workspaceId), eq(activityChoices.userId, userId));
}

export async function placeChoicesOf(transaction: Transaction, actor: Actor): Promise<PlaceChoices> {
  const rows = await transaction
    .select({ kind: activityChoices.placeKind, id: activityChoices.placeId, projectId: activityChoices.projectId, availableTaskId: tasks.id })
    .from(activityChoices)
    .leftJoin(projectTasks, isTaskOnProject(activityChoices))
    .leftJoin(tasks, isUnarchivedTask)
    .where(choicesOf(actor));
  return new Map(
    rows.map(({ projectId, availableTaskId, ...place }) => [placeKeyOf(place), projectId ? { projectId, taskId: availableTaskId } : "never suggested"]),
  );
}

export async function rememberPlace(transaction: Transaction, actor: Actor, place: ActivityPlace, choice: PlaceChoice) {
  const chosen = { placeName: place.name, ...(choice === "never suggested" ? { projectId: null, taskId: null } : choice) };
  await transaction
    .insert(activityChoices)
    .values({ workspaceId: actor.workspaceId, userId: actor.userId, placeKind: place.kind, placeId: idWithoutCase(place), ...chosen })
    .onConflictDoUpdate({
      target: [activityChoices.workspaceId, activityChoices.userId, activityChoices.placeKind, activityChoices.placeId],
      set: { ...chosen, chosenAt: sql`now()` },
    });
}

export function listNeverSuggestedPlaces(database: Database, actor: Actor): Promise<ActivityPlace[]> {
  return asUser(database, actor, (transaction) =>
    transaction
      .select({ kind: activityChoices.placeKind, id: activityChoices.placeId, name: activityChoices.placeName })
      .from(activityChoices)
      .where(and(choicesOf(actor), isNull(activityChoices.projectId)))
      .orderBy(asc(activityChoices.placeName), asc(activityChoices.placeKind), asc(activityChoices.placeId)),
  );
}

export async function suggestPlaceAgain(database: Database, actor: Actor, place: PlaceKey) {
  await asUser(database, actor, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    await transaction
      .delete(activityChoices)
      .where(and(choicesOf(actor), eq(activityChoices.placeKind, place.kind), eq(activityChoices.placeId, idWithoutCase(place)), isNull(activityChoices.projectId)));
  });
}

export async function forgetActivityChoicesOf(transaction: Transaction, person: PersonInWorkspace) {
  await transaction.delete(activityChoices).where(choicesOf(person));
}
