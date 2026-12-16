import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { previewOf, stagedImportOf } from "./staged-import";
import { refuseUnlessAdmin } from "../../identity/admins-only";

export function getImportPreview(database: Database, actor: Actor, importId: string) {
  refuseUnlessAdmin(actor, "imports");
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    previewOf(transaction, actor, await stagedImportOf(transaction, actor, importId)),
  );
}
