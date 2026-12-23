import { and, eq, isNull, users, type Transaction } from "@huygen/db";
import { Unauthenticated } from "./identity";

export async function lockAccount(transaction: Transaction, userId: string) {
  const [account] = await transaction
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .for("no key update");
  if (!account) throw new Unauthenticated();
}
