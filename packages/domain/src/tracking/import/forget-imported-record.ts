import { and, eq, importedRecords, type ImportedRecordKind, type Transaction } from "@huygen/db";
import { oneImportAtATime } from "./import-lock";

export async function forgetImportedRecord(transaction: Transaction, workspaceId: string, kind: ImportedRecordKind, recordId: string) {
  await oneImportAtATime(transaction, workspaceId);
  await transaction
    .delete(importedRecords)
    .where(and(eq(importedRecords.workspaceId, workspaceId), eq(importedRecords.kind, kind), eq(importedRecords.recordId, recordId)));
}
