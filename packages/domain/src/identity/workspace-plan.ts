import { eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { dayInMilliseconds } from "../calendar-date";
import { refuseUnlessAdmin } from "./admins-only";
import type { Actor } from "./identity";

export type SubscriptionStatus = "incomplete" | "incomplete_expired" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "paused";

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

export const defaultFreeAccessDays = 30;

const paidStatuses: readonly SubscriptionStatus[] = ["active", "trialing", "past_due"];

export function planOf({ freeAccessUntil, subscriptionStatus }: PlanSituation, now: Date): Plan {
  if (freeAccessUntil > now) return "paid";
  return subscriptionStatus !== null && paidStatuses.includes(subscriptionStatus) ? "paid" : "free";
}

function daysLeftUntil(moment: Date, now: Date) {
  return Math.max(0, Math.ceil((moment.getTime() - now.getTime()) / dayInMilliseconds));
}

async function freeAccessUntilOf(transaction: Transaction, workspaceId: string) {
  const [workspace] = await transaction.select({ freeAccessUntil: workspaces.freeAccessUntil }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return workspace!.freeAccessUntil;
}

export async function planIn(transaction: Transaction, workspaceId: string, now: Date): Promise<Plan> {
  return planOf({ freeAccessUntil: await freeAccessUntilOf(transaction, workspaceId), subscriptionStatus: null }, now);
}

export async function getWorkspacePlan(database: Database, actor: Actor, { billing, now = new Date() }: PlanQuery): Promise<WorkspacePlan> {
  if (!billing) throw new BillingNotConfigured();
  refuseUnlessAdmin(actor, "plan");
  const freeAccessUntil = await inWorkspace(database, actor.workspaceId, (transaction) => freeAccessUntilOf(transaction, actor.workspaceId));
  return {
    plan: planOf({ freeAccessUntil, subscriptionStatus: null }, now),
    freeAccessUntil,
    daysOfFreeAccessLeft: daysLeftUntil(freeAccessUntil, now),
  };
}
