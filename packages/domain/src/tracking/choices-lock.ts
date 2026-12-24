import { sql, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { asUser } from "./suggestion";

function choicesKey(workspaceId: string) {
  return sql`hashtextextended(${`remembered-choices:${workspaceId}`}, 0)`;
}

export async function lockChoicesAgainstRemembering(transaction: Transaction, workspaceId: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(${choicesKey(workspaceId)})`);
}

export function asUserRemembering<T>(database: Database, actor: Actor, work: (transaction: Transaction) => Promise<T>) {
  return asUser(database, actor, async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock_shared(${choicesKey(actor.workspaceId)})`);
    return work(transaction);
  });
}
