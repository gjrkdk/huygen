import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";

export const applicationRole = "huygen_app";

export function createDatabase(url: string) {
  return drizzle(postgres(url, { onnotice: () => {}, connection: { role: applicationRole } }), { schema });
}

export type Database = ReturnType<typeof createDatabase>;

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function closeDatabase(database: Database) {
  await database.$client.end();
}

export async function enterWorkspace(transaction: Transaction, workspaceId: string) {
  await transaction.execute(sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`);
}

export function inWorkspace<T>(database: Database, workspaceId: string, work: (transaction: Transaction) => Promise<T>) {
  return database.transaction(async (transaction) => {
    await enterWorkspace(transaction, workspaceId);
    return work(transaction);
  });
}

export function asMemberUser<T>(database: Database, userId: string, work: (transaction: Transaction) => Promise<T>) {
  return database.transaction(async (transaction) => {
    await enterMemberUser(transaction, userId);
    return work(transaction);
  });
}

export async function enterInvitation(transaction: Transaction, tokenHash: string) {
  await transaction.execute(sql`select set_config('huygen.invitation_token_hash', ${tokenHash}, true)`);
}

export function asMachine<T>(database: Database, tokenHash: string, work: (transaction: Transaction) => Promise<T>) {
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('huygen.machine_token_hash', ${tokenHash}, true)`);
    return work(transaction);
  });
}

export function asPeppolCompany<T>(database: Database, companyId: string, work: (transaction: Transaction) => Promise<T>) {
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('huygen.peppol_company_id', ${companyId}, true)`);
    return work(transaction);
  });
}

export async function enterMemberUser(transaction: Transaction, userId: string) {
  await transaction.execute(sql`select set_config('huygen.user_id', ${userId}, true)`);
}
