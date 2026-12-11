import { auditRecords, type AuditAction, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";

export interface AuditChange {
  action: AuditAction;
  subjectId: string;
  before: unknown;
  after: unknown;
}

export async function recordAudit(transaction: Transaction, actor: Pick<Actor, "userId" | "workspaceId">, change: AuditChange) {
  await transaction.insert(auditRecords).values({
    workspaceId: actor.workspaceId,
    actorUserId: actor.userId,
    ...change,
  });
}
