import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { loadInvoiceSummaries } from "./invoice-store";

export function listInvoices(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, (transaction) => loadInvoiceSummaries(transaction, actor.workspaceId));
}
