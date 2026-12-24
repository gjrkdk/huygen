import { and, clients, eq, inWorkspace, isNull, members, type Database, type Transaction } from "@huygen/db";
import { freeClientLimit, freeMemberLimit } from "./free-plan-limits";
import type { Actor } from "./identity";
import { planIn } from "./workspace-plan";

export type CountedFreePlanLimit = "members" | "clients";

export interface LimitExcess {
  limit: CountedFreePlanLimit;
  count: number;
}

export interface ReadOnlyState {
  readOnly: boolean;
  excesses: LimitExcess[];
  canUpgrade: boolean;
}

const allowedCounts: Record<CountedFreePlanLimit, number> = { members: freeMemberLimit, clients: freeClientLimit };

const reasons: Record<CountedFreePlanLimit, (count: number) => string> = {
  members: (count) => `it has ${count} members, and the free plan has one, the owner`,
  clients: (count) => `it has ${count} clients, and the free plan has at most ${freeClientLimit}`,
};

const waysBack: Record<CountedFreePlanLimit, { todo: string; doing: string }> = {
  members: { todo: "remove members", doing: "removing members" },
  clients: { todo: "delete clients", doing: "deleting clients" },
};

function remedyOf(excesses: LimitExcess[], canUpgrade: boolean) {
  const ways = excesses.map(({ limit }) => waysBack[limit]);
  if (canUpgrade) return `To make changes again, upgrade on the plan page in the settings, or ${ways.map(({ todo }) => todo).join(" and ")}.`;
  return `The owner of the workspace can make it writable again by upgrading on the plan page in the settings or by ${ways.map(({ doing }) => doing).join(" and ")}.`;
}

export class WorkspaceReadOnly extends Error {
  readonly canUpgrade: boolean;

  constructor(
    readonly excesses: LimitExcess[],
    actor: Partial<Pick<Actor, "role">>,
  ) {
    const canUpgrade = actor.role === "owner";
    super(`This workspace is read only: ${excesses.map(({ limit, count }) => reasons[limit](count)).join("; ")}. ${remedyOf(excesses, canUpgrade)}`);
    this.canUpgrade = canUpgrade;
  }
}

const writableTransactions = new WeakSet<Transaction>();

async function countsIn(transaction: Transaction, workspaceId: string): Promise<Record<CountedFreePlanLimit, number>> {
  return {
    members: await transaction.$count(members, and(eq(members.workspaceId, workspaceId), isNull(members.endedAt))),
    clients: await transaction.$count(clients, eq(clients.workspaceId, workspaceId)),
  };
}

async function excessesIn(transaction: Transaction, { workspaceId, billing }: Pick<Actor, "workspaceId"> & Partial<Pick<Actor, "billing">>, now: Date): Promise<LimitExcess[]> {
  if (!billing || (await planIn(transaction, workspaceId, now)) !== "free") return [];
  const counts = await countsIn(transaction, workspaceId);
  return (["members", "clients"] as const).filter((limit) => counts[limit] > allowedCounts[limit]).map((limit) => ({ limit, count: counts[limit] }));
}

export function allowWhileReadOnly(transaction: Transaction) {
  writableTransactions.add(transaction);
}

export async function refuseWhileReadOnly(transaction: Transaction, actor: Pick<Actor, "workspaceId"> & Partial<Pick<Actor, "role" | "billing">>, now = new Date()) {
  if (writableTransactions.has(transaction)) return;
  const excesses = await excessesIn(transaction, actor, now);
  if (excesses.length > 0) throw new WorkspaceReadOnly(excesses, actor);
  writableTransactions.add(transaction);
}

export async function getReadOnlyState(database: Database, actor: Actor, now = new Date()): Promise<ReadOnlyState> {
  const excesses = await inWorkspace(database, actor.workspaceId, (transaction) => excessesIn(transaction, actor, now));
  return { readOnly: excesses.length > 0, excesses, canUpgrade: actor.role === "owner" };
}
