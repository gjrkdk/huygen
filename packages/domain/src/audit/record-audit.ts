import { auditRecords, type AuditAction, type Transaction } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { appOf } from "../identity/channel";
import { refuseWhileReadOnly } from "../identity/read-only-workspace";

export interface AuditChange {
  action: AuditAction;
  subjectId: string;
  before: unknown;
  after: unknown;
}

export async function recordAudit(transaction: Transaction, actor: Pick<Actor, "userId" | "workspaceId" | "channel"> & Partial<Pick<Actor, "role" | "billing">>, change: AuditChange) {
  await refuseWhileReadOnly(transaction, actor);
  await transaction.insert(auditRecords).values({
    workspaceId: actor.workspaceId,
    actorUserId: actor.userId,
    actorApp: appOf(actor),
    ...change,
  });
}
