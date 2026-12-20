import { clients, eq, sql, workspaces, type Transaction } from "@huygen/db";
import type { Actor } from "./identity";
import { planIn, type PlanQuery } from "./workspace-plan";

export type FreePlanLimit = "members" | "clients" | "peppol";

export const freeMemberLimit = 1;

export const freeClientLimit = 2;

const limits: Record<FreePlanLimit, string> = {
  members: "The free plan has one member, the owner. Inviting a colleague needs the paid plan",
  clients: `The free plan has at most ${freeClientLimit} clients. Adding another client needs the paid plan`,
  peppol: "The free plan does not send invoices over Peppol. Sending over Peppol needs the paid plan",
};

export class FreePlanLimitReached extends Error {
  readonly canUpgrade: boolean;

  constructor(
    readonly limit: FreePlanLimit,
    actor: Pick<Actor, "role">,
  ) {
    const canUpgrade = actor.role === "owner";
    super(`${limits[limit]}: ${canUpgrade ? "upgrade on the plan page in the settings." : "the owner of the workspace can upgrade on the plan page in the settings."}`);
    this.canUpgrade = canUpgrade;
  }
}

export const noPlanLimits: PlanQuery = { billing: false };

async function onTheFreePlan(transaction: Transaction, workspaceId: string, { billing, now = new Date() }: PlanQuery) {
  return billing && (await planIn(transaction, workspaceId, now)) === "free";
}

export async function refuseOnTheFreePlan(transaction: Transaction, actor: Pick<Actor, "workspaceId" | "role">, limit: Exclude<FreePlanLimit, "clients">, plan: PlanQuery) {
  if (await onTheFreePlan(transaction, actor.workspaceId, plan)) throw new FreePlanLimitReached(limit, actor);
}

export async function refuseClientsBeyondTheFreePlan(transaction: Transaction, actor: Actor, adding: number, plan: PlanQuery) {
  if (adding === 0 || !(await onTheFreePlan(transaction, actor.workspaceId, plan))) return;
  await transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)).for("update");
  const [counted] = await transaction.select({ existing: sql<number>`count(*)::int` }).from(clients).where(eq(clients.workspaceId, actor.workspaceId));
  if (counted!.existing + adding > freeClientLimit) throw new FreePlanLimitReached("clients", actor);
}
