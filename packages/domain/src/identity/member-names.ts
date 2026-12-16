import { and, eq, inArray, members, users, type Transaction } from "@huygen/db";

export async function namesOfMembers(transaction: Transaction, workspaceId: string, userIds: string[]): Promise<Map<string, string>> {
  const distinct = [...new Set(userIds)];
  if (distinct.length === 0) return new Map();
  const rows = await transaction
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.workspaceId, workspaceId), inArray(members.userId, distinct)));
  return new Map(rows.map(({ userId, name, email }) => [userId, name || email]));
}
