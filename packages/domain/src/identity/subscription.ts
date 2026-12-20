import { and, eq, handledBillingEvents, inWorkspace, isNull, members, sql, workspaces, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { dayInMilliseconds } from "../calendar-date";
import type { BillingInterval, BillingPort, Subscription } from "./billing-port";
import { Forbidden, type Actor } from "./identity";
import { BillingNotConfigured, countsAsPaid } from "./workspace-plan";

export const billingProviderActorId = "billing-provider";

export class SubscriptionAlreadyActive extends Error {
  constructor() {
    super("The workspace already pays for the plan.");
  }
}

export class NoSubscriptionToManage extends Error {
  constructor() {
    super("The workspace has no subscription to manage yet. Pay for the plan first.");
  }
}

export interface CheckoutChoice {
  interval: BillingInterval;
  successUrl: string;
  cancelUrl: string;
  now?: Date;
}

const shortestTrialInMilliseconds = 2 * dayInMilliseconds;

export async function startCheckout(database: Database, actor: Actor, billing: BillingPort | null, { interval, successUrl, cancelUrl, now = new Date() }: CheckoutChoice) {
  if (billing === null) throw new BillingNotConfigured();
  if (actor.role !== "owner") throw new Forbidden("Only the owner pays for the plan.");
  const { workspace, activeMembers } = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [workspace] = await transaction
      .select({
        freeAccessUntil: workspaces.freeAccessUntil,
        customerId: workspaces.stripeCustomerId,
        status: workspaces.subscriptionStatus,
      })
      .from(workspaces)
      .where(eq(workspaces.id, actor.workspaceId));
    const [active] = await transaction
      .select({ count: sql<number>`count(*)::int` })
      .from(members)
      .where(and(eq(members.workspaceId, actor.workspaceId), isNull(members.endedAt)));
    return { workspace: workspace!, activeMembers: active!.count };
  });
  if (countsAsPaid(workspace.status)) throw new SubscriptionAlreadyActive();
  const trialLongEnough = workspace.freeAccessUntil.getTime() - now.getTime() > shortestTrialInMilliseconds;
  return billing.startCheckout({
    workspaceId: actor.workspaceId,
    interval,
    quantity: activeMembers,
    customerEmail: actor.email,
    customerId: workspace.customerId,
    trialEnd: trialLongEnough ? workspace.freeAccessUntil : null,
    successUrl,
    cancelUrl,
  });
}

export async function openCustomerPortal(database: Database, actor: Actor, billing: BillingPort | null, { returnUrl }: { returnUrl: string }) {
  if (billing === null) throw new BillingNotConfigured();
  if (actor.role !== "owner") throw new Forbidden("Only the owner manages the subscription.");
  const [workspace] = await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction.select({ customerId: workspaces.stripeCustomerId }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)),
  );
  if (!workspace?.customerId) throw new NoSubscriptionToManage();
  return billing.openPortal({ customerId: workspace.customerId, returnUrl });
}

export interface BillingEvent {
  eventId: string;
  subscriptionId: string;
  workspaceId: string;
}

const storedColumns = {
  stripeCustomerId: workspaces.stripeCustomerId,
  subscriptionId: workspaces.subscriptionId,
  subscriptionStatus: workspaces.subscriptionStatus,
  subscriptionInterval: workspaces.subscriptionInterval,
  subscriptionQuantity: workspaces.subscriptionQuantity,
  subscriptionPeriodEnd: workspaces.subscriptionPeriodEnd,
  subscriptionCancelAt: workspaces.subscriptionCancelAt,
  subscriptionPricePerMemberAmount: workspaces.subscriptionPricePerMemberAmount,
  subscriptionPricePerMemberCurrency: workspaces.subscriptionPricePerMemberCurrency,
};

function columnsOf(subscription: Subscription) {
  return {
    stripeCustomerId: subscription.customerId,
    subscriptionId: subscription.id,
    subscriptionStatus: subscription.status,
    subscriptionInterval: subscription.interval,
    subscriptionQuantity: subscription.quantity,
    subscriptionPeriodEnd: subscription.currentPeriodEnd,
    subscriptionCancelAt: subscription.cancelAt,
    subscriptionPricePerMemberAmount: subscription.pricePerMember?.amount ?? null,
    subscriptionPricePerMemberCurrency: subscription.pricePerMember?.currency ?? null,
  };
}

export async function keepSubscription(database: Database, billing: BillingPort, { eventId, subscriptionId, workspaceId }: BillingEvent) {
  return inWorkspace(database, workspaceId, async (transaction) => {
    const [before] = await transaction.select(storedColumns).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    if (!before) return { handled: false };
    const anotherOneIsPaid = before.subscriptionId !== subscriptionId && countsAsPaid(before.subscriptionStatus);
    if (anotherOneIsPaid) return { handled: false };
    const [first] = await transaction
      .insert(handledBillingEvents)
      .values({ eventId, workspaceId })
      .onConflictDoNothing()
      .returning({ eventId: handledBillingEvents.eventId });
    if (!first) return { handled: false };
    const subscription = await billing.readSubscription(subscriptionId);
    if (subscription.workspaceId !== workspaceId) return { handled: false };
    const after = columnsOf(subscription);
    await transaction.update(workspaces).set(after).where(eq(workspaces.id, workspaceId));
    await recordAudit(transaction, { userId: billingProviderActorId, workspaceId }, {
      action: "workspace.subscription_changed",
      subjectId: workspaceId,
      before,
      after,
    });
    return { handled: true };
  });
}
