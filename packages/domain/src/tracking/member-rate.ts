import { and, eq, members, type Transaction } from "@huygen/db";
import { todayInUtc } from "../calendar-date";
import type { Money } from "./project";
import { historiesBy, selectMemberRates, type DatedRate } from "./project-rate";

export interface MemberRates {
  hourlyRate: Money | null;
  rates: DatedRate[];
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

export class MemberNotFound extends Error {
  constructor() {
    super("The workspace has no such member.");
  }
}

export async function lockMember(transaction: Transaction, workspaceId: string, userId: string) {
  const [member] = await transaction
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)))
    .for("update");
  if (!member) throw new MemberNotFound();
}
