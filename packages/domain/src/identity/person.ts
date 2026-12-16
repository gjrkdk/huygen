import { and, eq, members, timeEntries, users } from "@huygen/db";
import { displayName } from "./display-name";

export const personColumns = { personName: displayName, personEndedAt: members.endedAt };

export const membershipOfEntry = and(eq(members.workspaceId, timeEntries.workspaceId), eq(members.userId, timeEntries.userId));

export const userOfMembership = eq(users.id, members.userId);

export function personOf({ personName, personEndedAt }: { personName: string; personEndedAt: Date | null }) {
  return personEndedAt ? `${personName} (removed)` : personName;
}
