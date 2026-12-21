import { eq, inWorkspace, workspaces, type Database, type Transaction } from "@huygen/db";
import { dayInMilliseconds } from "../calendar-date";
import { refuseUnlessAdmin } from "./admins-only";
import type { BillingInterval, PricePerMember, SubscriptionStatus } from "./billing-port";
import type { Actor } from "./identity";

export type Plan = "free" | "paid";

export const paidStatuses = ["active", "trialing", "past_due"] as const satisfies readonly SubscriptionStatus[];

export type PaidStatus = (typeof paidStatuses)[number];

export interface PlanSubscription {
  status: PaidStatus;
  interval: BillingInterval;
  quantity: number;
  currentPeriodEnd: Date;
  cancelAt: Date | null;
  pricePerMember: PricePerMember | null;
}

export interface WorkspacePlan {
  plan: Plan;
  freeAccessUntil: Date;
  daysOfFreeAccessLeft: number;
  subscription: PlanSubscription | null;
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

export function countsAsPaid(status: SubscriptionStatus | null): status is PaidStatus {
  return paidStatuses.some((paid) => paid === status);
}

const endedStatuses: readonly SubscriptionStatus[] = ["canceled", "incomplete_expired"];

export function hasEnded(status: SubscriptionStatus) {
  return endedStatuses.includes(status);
}

export function planOf({ freeAccessUntil, subscriptionStatus }: PlanSituation, now: Date): Plan {
  if (freeAccessUntil > now) return "paid";
  return countsAsPaid(subscriptionStatus) ? "paid" : "free";
}

function daysLeftUntil(moment: Date, now: Date) {
  const remaining = moment.getTime() - now.getTime();
  if (remaining <= 0) return 0;
  return Math.max(1, Math.floor(remaining / dayInMilliseconds));
}

export async function planIn(transaction: Transaction, workspaceId: string, now: Date): Promise<Plan> {
  const [situation] = await transaction
    .select({ freeAccessUntil: workspaces.freeAccessUntil, subscriptionStatus: workspaces.subscriptionStatus })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return planOf(situation!, now);
}

export async function getWorkspacePlan(database: Database, actor: Actor, { billing, now = new Date() }: PlanQuery): Promise<WorkspacePlan> {
  if (!billing) throw new BillingNotConfigured();
  refuseUnlessAdmin(actor, "plan");
  const [workspace] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .select({
        freeAccessUntil: workspaces.freeAccessUntil,
        status: workspaces.subscriptionStatus,
        interval: workspaces.subscriptionInterval,
        quantity: workspaces.subscriptionQuantity,
        currentPeriodEnd: workspaces.subscriptionPeriodEnd,
        cancelAt: workspaces.subscriptionCancelAt,
        priceAmount: workspaces.subscriptionPricePerMemberAmount,
        priceCurrency: workspaces.subscriptionPricePerMemberCurrency,
      })
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId)),
  );
  const { freeAccessUntil, status, interval, quantity, currentPeriodEnd, cancelAt, priceAmount, priceCurrency } = workspace!;
  const shown = actor.role === "owner" && countsAsPaid(status);
  return {
    plan: planOf({ freeAccessUntil, subscriptionStatus: status }, now),
    freeAccessUntil,
    daysOfFreeAccessLeft: daysLeftUntil(freeAccessUntil, now),
    subscription: shown
      ? {
          status,
          interval: interval!,
          quantity: quantity!,
          currentPeriodEnd: currentPeriodEnd!,
          cancelAt,
          pricePerMember: priceAmount === null ? null : { amount: priceAmount, currency: priceCurrency! },
        }
      : null,
  };
}
