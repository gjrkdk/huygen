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

export interface MembershipChange {
  billing?: BillingPort | null | undefined;
  now?: Date | undefined;
}

export async function liveSubscriptionOf(transaction: Transaction, workspaceId: string) {
  const subscription = await lockedSubscriptionOf(transaction, workspaceId);
  if (!subscription?.id || subscription.status === null || hasEnded(subscription.status)) return null;
  return subscription.id;
}

export async function cancelSubscriptions(billing: BillingPort | null, subscriptionIds: (string | null)[]) {
  if (billing === null) return;
  for (const subscriptionId of subscriptionIds) {
    if (subscriptionId !== null) await billing.cancelSubscription(subscriptionId);
  }
}
