import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { previewOf, stagedImportOf } from "./staged-import";

export function getImportPreview(database: Database, actor: Actor, importId: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) =>
    previewOf(transaction, actor.workspaceId, await stagedImportOf(transaction, actor, importId)),
  );
}
