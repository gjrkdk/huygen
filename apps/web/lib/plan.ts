import type { PlanTexts } from "./plan-texts";

interface PlanState {
  plan: keyof PlanTexts["planName"];
  daysOfFreeAccessLeft: number;
}

export function showsFreeAccess({ plan, daysOfFreeAccessLeft }: PlanState) {
  return plan === "free" || daysOfFreeAccessLeft > 0;
}

type SubscriptionStatus = "active" | "trialing" | "past_due";

export function showsPaymentFailed({ subscription }: { subscription: { status: SubscriptionStatus } | null }) {
  return subscription?.status === "past_due";
}
