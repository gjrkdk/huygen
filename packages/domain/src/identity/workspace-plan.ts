import { eq, inWorkspace, workspaces, type Database } from "@huygen/db";
import { refuseUnlessAdmin } from "./admins-only";
import type { Actor } from "./identity";

export const subscriptionStatuses = ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "canceled", "unpaid", "paused"] as const;

export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

export type Plan = "free" | "paid";

export interface WorkspacePlan {
  plan: Plan;
  freeAccessUntil: Date;
  daysOfFreeAccessLeft: number;
}

export interface PlanSituation {
  freeAccessUntil: Date;
  subscriptionStatus: SubscriptionStatus | null;
}

export interface PlanQuery {
  billing: boolean;
  now?: Date;
}

export class BillingNotConfigured extends Error {
  constructor() {
    super("Billing is not set up on this server.");
  }
}

const paidStatuses: readonly SubscriptionStatus[] = ["active", "trialing", "past_due"];

const day = 24 * 60 * 60 * 1000;

export function planOf({ freeAccessUntil, subscriptionStatus }: PlanSituation, now: Date): Plan {
  if (freeAccessUntil > now) return "paid";
  return subscriptionStatus !== null && paidStatuses.includes(subscriptionStatus) ? "paid" : "free";
}

function daysLeftUntil(moment: Date, now: Date) {
  return Math.max(0, Math.ceil((moment.getTime() - now.getTime()) / day));
}

export async function getWorkspacePlan(database: Database, actor: Actor, { billing, now = new Date() }: PlanQuery): Promise<WorkspacePlan> {
  if (!billing) throw new BillingNotConfigured();
  refuseUnlessAdmin(actor, "plan");
  const [workspace] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.select({ freeAccessUntil: workspaces.freeAccessUntil }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)),
  );
  const { freeAccessUntil } = workspace!;
  return {
    plan: planOf({ freeAccessUntil, subscriptionStatus: null }, now),
    freeAccessUntil,
    daysOfFreeAccessLeft: daysLeftUntil(freeAccessUntil, now),
  };
}
