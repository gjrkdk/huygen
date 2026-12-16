import type { Transaction } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Money } from "./project";
import { historiesBy, selectMemberRates, type ProjectRate } from "./project-rate";

export interface MemberRates {
  hourlyRate: Money | null;
  rates: ProjectRate[];
}

export async function memberRatesOf(transaction: Transaction, workspaceId: string, userIds: string[]) {
  const histories = historiesBy(await selectMemberRates(transaction, workspaceId), "userId");
  const today = todayInUtc();
  return new Map<string, MemberRates>(
    userIds.map((userId) => {
      const rates = histories.get(userId)?.newestFirst ?? [];
      return [userId, { hourlyRate: rates.find((rate) => rate.startsOn <= today)?.hourlyRate ?? null, rates }];
    }),
  );
}
