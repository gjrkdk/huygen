import { inWorkspace, sql, type Database, type SQL, type Transaction } from "@huygen/db";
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
  rowsFirstNeeds: SQL,
  first: () => Promise<First>,
  second: () => Promise<Second>,
) {
  const started = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    await transaction.execute(rowsFirstNeeds);
    const firstOutcome = Promise.allSettled([first()]);
    const firstProcess = await processWaitingFor(database, await ownProcess(transaction));
    const secondOutcome = Promise.allSettled([second()]);
    await processWaitingFor(database, firstProcess);
    return { firstOutcome, secondOutcome };
  });
  const [firstOutcome] = await started.firstOutcome;
  const [secondOutcome] = await started.secondOutcome;
  return { first: firstOutcome, second: secondOutcome };
}
