import { and, eq, isNull, members, sql, timeEntries, users } from "@huygen/db";
import { displayName } from "./display-name";

const removed = sql<boolean>`${members.endedAt} is not null and ${users.deletedAt} is null`;

export const personColumns = { personName: displayName, personRemoved: removed };

export class MemberNotFound extends Error {
  constructor() {
    super("This person is not a member of the workspace.");
  }
}

export function activeMembershipsIn(workspaceId: string) {
  return and(eq(members.workspaceId, workspaceId), isNull(members.endedAt));
}

export function activeMembership(workspaceId: string, userId: string) {
  return and(activeMembershipsIn(workspaceId), eq(members.userId, userId));
}

export const membershipOfEntry = and(eq(members.workspaceId, timeEntries.workspaceId), eq(members.userId, timeEntries.userId));

export const userOfMembership = eq(users.id, members.userId);

export function shownNameOf({ personName, personRemoved }: { personName: string; personRemoved: boolean }) {
  return personRemoved ? `${personName} (removed)` : personName;
}
