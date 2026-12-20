import { and, eq, isNull, members, sql, workspaces, type Transaction } from "@huygen/db";
import type { BillingPort } from "./billing-port";
import { countsAsPaid, hasEnded } from "./workspace-plan";

async function lockedSubscriptionOf(transaction: Transaction, workspaceId: string) {
  const [workspace] = await transaction
    .select({ id: workspaces.subscriptionId, status: workspaces.subscriptionStatus })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("update");
  return workspace;
}

export async function activeMemberCount(transaction: Transaction, workspaceId: string) {
  const [active] = await transaction
    .select({ count: sql<number>`count(*)::int` })
    .from(members)
    .where(and(eq(members.workspaceId, workspaceId), isNull(members.endedAt)));
  return active!.count;
}

export async function followPaidMembers(transaction: Transaction, workspaceId: string, billing: BillingPort | null) {
  if (billing === null) return;
  const subscription = await lockedSubscriptionOf(transaction, workspaceId);
  if (!subscription?.id || !countsAsPaid(subscription.status)) return;
  await billing.changeQuantity(subscription.id, await activeMemberCount(transaction, workspaceId));
}

export async function cancelSubscriptionOf(transaction: Transaction, workspaceId: string, billing: BillingPort | null) {
  if (billing === null) return;
  const subscription = await lockedSubscriptionOf(transaction, workspaceId);
  if (!subscription?.id || subscription.status === null || hasEnded(subscription.status)) return;
  await billing.cancelSubscription(subscription.id);
}
