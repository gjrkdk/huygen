import { inWorkspace, sql, type Database, type Transaction } from "@huygen/db";
import type { Actor } from "../src/identity/identity";

async function processWaitingFor(database: Database, holder: number): Promise<number> {
  for (;;) {
    const [waiting] = await database.execute<{ pid: number }>(sql`select pid from pg_locks where not granted and ${holder} = any(pg_blocking_pids(pid)) limit 1`);
    if (waiting) return waiting.pid;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function ownProcess(transaction: Transaction) {
  const [own] = await transaction.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  return own!.pid;
}

export async function whileFirstIsHalfway<First, Second>(
  database: Database,
  actor: Actor,
  takeWhatFirstNeeds: (transaction: Transaction) => Promise<unknown>,
  first: () => Promise<First>,
  second: () => Promise<Second>,
) {
  const outcomes: { first?: Promise<PromiseSettledResult<First>[]>; second?: Promise<PromiseSettledResult<Second>[]> } = {};
  const bothWaiting = new Error("Both are waiting.");
  await inWorkspace(database, actor.workspaceId, async (transaction) => {
    await takeWhatFirstNeeds(transaction);
    outcomes.first = Promise.allSettled([first()]);
    const firstProcess = await processWaitingFor(database, await ownProcess(transaction));
    outcomes.second = Promise.allSettled([second()]);
    await processWaitingFor(database, firstProcess);
    throw bothWaiting;
  }).catch((error: unknown) => {
    if (error !== bothWaiting) throw error;
  });
  return { first: (await outcomes.first!)[0]!, second: (await outcomes.second!)[0]! };
}
