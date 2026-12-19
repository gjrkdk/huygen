import { and, eq, isNull, members, timeEntries, users } from "@huygen/db";
import { deletedUserName, displayName } from "./display-name";

export const personColumns = { personName: displayName, personEndedAt: members.endedAt };

export class MemberNotFound extends Error {
  constructor() {
    super("This person is not a member of the workspace.");
  }
}

export function activeMembership(workspaceId: string, userId: string) {
  return and(eq(members.workspaceId, workspaceId), eq(members.userId, userId), isNull(members.endedAt));
}

export const membershipOfEntry = and(eq(members.workspaceId, timeEntries.workspaceId), eq(members.userId, timeEntries.userId));

export const userOfMembership = eq(users.id, members.userId);

export function shownNameOf({ personName, personEndedAt }: { personName: string; personEndedAt: Date | null }) {
  return personEndedAt && personName !== deletedUserName ? `${personName} (removed)` : personName;
}
