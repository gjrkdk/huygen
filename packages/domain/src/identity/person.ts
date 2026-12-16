import { and, eq, members, timeEntries, users } from "@huygen/db";

export const personColumns = { personName: users.name, personEmail: users.email, personEndedAt: members.endedAt };

export const membershipOfEntry = and(eq(members.workspaceId, timeEntries.workspaceId), eq(members.userId, timeEntries.userId));

export const userOfMembership = eq(users.id, members.userId);

export function personOf({ personName, personEmail, personEndedAt }: { personName: string; personEmail: string; personEndedAt: Date | null }) {
  const name = personName || personEmail;
  return personEndedAt ? `${name} (removed)` : name;
}
