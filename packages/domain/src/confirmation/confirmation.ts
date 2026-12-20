import { createHash, randomBytes } from "node:crypto";
import { and, confirmations, eq, sql, type ConfirmableAction, type Transaction } from "@huygen/db";
import type { Actor, WorkspaceMember } from "../identity/identity";
import { ConfirmationRefused } from "./confirmation-refused";
import { refuseWhileReadOnly } from "../identity/read-only-workspace";

export const minutesValid = 10;

const askAgain = "Call the tool again without a code for a new preview and code.";

export const refusals = {
  notForThis: `This confirmation code is not valid for this action. ${askAgain}`,
  used: `This confirmation code has already been used. ${askAgain}`,
  expired: `This confirmation code has expired: a code is valid for ${minutesValid} minutes. ${askAgain}`,
  changed: `What this confirmation code previewed has changed since, so it no longer confirms anything. ${askAgain}`,
};

export interface ConfirmationCode {
  code: string;
  expiresAt: string;
}

interface Subject {
  action: ConfirmableAction;
  subjectId: string;
}

function hashOf(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, canonical(nested)]),
    );
  }
  return value;
}

function fingerprintOf(preview: unknown) {
  return createHash("sha256").update(JSON.stringify(canonical(preview))).digest("hex");
}

export async function issueConfirmation(
  transaction: Transaction,
  actor: Actor,
  { action, subjectId, preview }: Subject & { preview: unknown },
): Promise<ConfirmationCode> {
  await refuseWhileReadOnly(transaction, actor);
  const code = randomBytes(24).toString("base64url");
  const [issued] = await transaction
    .insert(confirmations)
    .values({
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      codeHash: hashOf(code),
      action,
      subjectId,
      previewFingerprint: fingerprintOf(preview),
      expiresAt: sql`now() + make_interval(mins => ${minutesValid})`,
    })
    .returning({ expiresAt: confirmations.expiresAt });
  return { code, expiresAt: issued!.expiresAt.toISOString() };
}

export async function claimedConfirmation(transaction: Transaction, actor: Actor, { action, subjectId, code }: Subject & { code: string }) {
  const [confirmation] = await transaction
    .select({
      id: confirmations.id,
      userId: confirmations.userId,
      action: confirmations.action,
      subjectId: confirmations.subjectId,
      previewFingerprint: confirmations.previewFingerprint,
      used: sql<boolean>`${confirmations.usedAt} is not null`,
      expired: sql<boolean>`${confirmations.expiresAt} <= now()`,
    })
    .from(confirmations)
    .where(and(eq(confirmations.workspaceId, actor.workspaceId), eq(confirmations.codeHash, hashOf(code))))
    .for("update");
  const belongs =
    confirmation !== undefined &&
    confirmation.userId === actor.userId &&
    confirmation.action === action &&
    confirmation.subjectId === subjectId;
  if (!belongs) throw new ConfirmationRefused(refusals.notForThis);
  if (confirmation.used) throw new ConfirmationRefused(refusals.used);
  if (confirmation.expired) throw new ConfirmationRefused(refusals.expired);
  await transaction
    .update(confirmations)
    .set({ usedAt: sql`now()` })
    .where(and(eq(confirmations.workspaceId, actor.workspaceId), eq(confirmations.id, confirmation.id)));
  return {
    rejectIfChanged(preview: unknown) {
      if (fingerprintOf(preview) !== confirmation.previewFingerprint) throw new ConfirmationRefused(refusals.changed);
    },
  };
}

export async function dropConfirmationsOf(transaction: Transaction, member: WorkspaceMember) {
  await transaction.delete(confirmations).where(and(eq(confirmations.workspaceId, member.workspaceId), eq(confirmations.userId, member.userId)));
}
