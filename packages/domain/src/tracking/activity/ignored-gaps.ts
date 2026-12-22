import { and, eq, gt, ignoredGaps, lt, type Transaction } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import { wholeMinuteOf } from "../duration";
import type { TimeRange, TimeSpan } from "../suggestion";

export function gapKeyOf({ startsAt, endsAt }: TimeSpan) {
  return `${wholeMinuteOf(startsAt).toISOString()} ${wholeMinuteOf(endsAt).toISOString()}`;
}

export async function ignoredGapsIn(transaction: Transaction, actor: Actor, { from, to }: TimeRange) {
  const ignored = await transaction
    .select({ startsAt: ignoredGaps.startsAt, endsAt: ignoredGaps.endsAt })
    .from(ignoredGaps)
    .where(and(eq(ignoredGaps.userId, actor.userId), lt(ignoredGaps.startsAt, to), gt(ignoredGaps.endsAt, from)));
  return new Set(ignored.map(gapKeyOf));
}

export async function rememberIgnoredGap(transaction: Transaction, actor: Actor, { startsAt, endsAt }: TimeSpan) {
  await refuseWhileReadOnly(transaction, actor);
  const remembered = await transaction
    .insert(ignoredGaps)
    .values({ userId: actor.userId, startsAt, endsAt })
    .onConflictDoNothing()
    .returning({ startsAt: ignoredGaps.startsAt });
  return remembered.length > 0;
}

export async function forgetIgnoredGapsOf(transaction: Transaction, userId: string) {
  await transaction.delete(ignoredGaps).where(eq(ignoredGaps.userId, userId));
}
