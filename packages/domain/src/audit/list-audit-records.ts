import { and, asc, auditRecords, eq, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";

export function listAuditRecords(database: Database, actor: Actor, subjectId: string) {
  return inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .select({
        action: auditRecords.action,
        actorUserId: auditRecords.actorUserId,
        occurredAt: auditRecords.occurredAt,
        subjectId: auditRecords.subjectId,
        before: auditRecords.before,
        after: auditRecords.after,
      })
      .from(auditRecords)
      .where(and(eq(auditRecords.workspaceId, actor.workspaceId), eq(auditRecords.subjectId, subjectId)))
      .orderBy(asc(auditRecords.occurredAt)),
  );
}
