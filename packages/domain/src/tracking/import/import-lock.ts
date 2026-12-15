import { sql, type Transaction } from "@huygen/db";

export async function oneImportAtATime(transaction: Transaction, workspaceId: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${`import ${workspaceId}`}))`);
}
