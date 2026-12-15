import { and, eq, imports, inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import { rejectInvalid } from "../../invalid-input";
import { previewOf, stagedImportOf } from "./staged-import";

export function choosePerson(database: Database, actor: Actor, importId: string, person: string) {
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const staged = await stagedImportOf(transaction, actor, importId);
    const known = (staged.data.people ?? []).some(({ sourceId }) => sourceId === person);
    rejectInvalid<"person">({ person: known ? undefined : "Choose a person from the account." });
    const data = { ...staged.data, person };
    await transaction
      .update(imports)
      .set({ stagedData: data })
      .where(and(eq(imports.workspaceId, actor.workspaceId), eq(imports.id, staged.id)));
    return previewOf(transaction, actor.workspaceId, { ...staged, data });
  });
}
