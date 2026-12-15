import { auditRecords, type AuditAction, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { appOf } from "../identity/channel";

export interface AuditChange {
  action: AuditAction;
  subjectId: string;
  before: unknown;
  after: unknown;
}

export async function recordAudit(transaction: Transaction, actor: Pick<Actor, "userId" | "workspaceId" | "channel">, change: AuditChange) {
  await transaction.insert(auditRecords).values({
    workspaceId: actor.workspaceId,
    actorUserId: actor.userId,
    actorApp: appOf(actor),
    ...change,
  });
}
