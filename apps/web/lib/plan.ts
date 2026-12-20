import type { WorkspacePlan } from "@huygen/api/client";
import type { PlanTexts } from "./plan-texts";

interface PlanState {
  plan: keyof PlanTexts["planName"];
  daysOfFreeAccessLeft: number;
}

export function showsFreeAccess({ plan, daysOfFreeAccessLeft }: PlanState) {
  return plan === "free" || daysOfFreeAccessLeft > 0;
}

export function showsPaymentFailed({ subscription }: { subscription: Pick<NonNullable<WorkspacePlan["subscription"]>, "status"> | null }) {
  return subscription?.status === "past_due";
}
