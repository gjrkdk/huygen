interface PlanState {
  plan: "paid" | "free";
  daysOfFreeAccessLeft: number;
}

export function showsFreeAccess({ plan, daysOfFreeAccessLeft }: PlanState) {
  return plan === "free" || daysOfFreeAccessLeft > 0;
}
