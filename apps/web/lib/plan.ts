import type { PlanTexts } from "./plan-texts";

interface PlanState {
  plan: keyof PlanTexts["planName"];
  daysOfFreeAccessLeft: number;
}

export function showsFreeAccess({ plan, daysOfFreeAccessLeft }: PlanState) {
  return plan === "free" || daysOfFreeAccessLeft > 0;
}
