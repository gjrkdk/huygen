import { and, desc, eq, imports, inWorkspace, isNotNull, type Database } from "@huygen/db";
import type { Actor } from "../../identity/identity";
import type { ImportCounts } from "./import-plan";
import { refuseUnlessAdmin } from "../../identity/admins-only";

export function listImports(database: Database, actor: Actor) {
  refuseUnlessAdmin(actor, "imports");
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const confirmed = await transaction
      .select({ id: imports.id, source: imports.source, tool: imports.tool, confirmedAt: imports.confirmedAt, counts: imports.counts })
      .from(imports)
      .where(and(eq(imports.workspaceId, actor.workspaceId), eq(imports.userId, actor.userId), isNotNull(imports.confirmedAt)))
      .orderBy(desc(imports.confirmedAt));
    return confirmed.flatMap(({ confirmedAt, counts, ...rest }) => (confirmedAt ? [{ ...rest, confirmedAt, counts: counts as ImportCounts }] : []));
  });
}
