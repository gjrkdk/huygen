import { imports, inWorkspace, type Database } from "@huygen/db";
import { refuseWhileReadOnly } from "../../identity/read-only-workspace";
import type { Actor } from "../../identity/identity";
import { InvalidInput, rejectInvalid } from "../../invalid-input";
import { workspaceCountryOf } from "../client";
import { toolOf, type FetchHarvest, type HarvestCredentials } from "./import-data";
import { HarvestCredentialsRefused, WorkspaceCountryMissing } from "./import-errors";
import { discardExpiredImports, previewOf, stagedImport } from "./staged-import";
import { refuseUnlessAdmin } from "../../identity/admins-only";

export async function stageHarvestImport(database: Database, actor: Actor, credentials: HarvestCredentials, fetchHarvest: FetchHarvest) {
  refuseUnlessAdmin(actor, "imports");
  const token = credentials.token.trim();
  const accountId = credentials.accountId.trim();
  rejectInvalid<keyof HarvestCredentials>({
    token: token ? undefined : "Enter a Harvest personal access token.",
    accountId: accountId ? undefined : "Enter your Harvest account id.",
  });
  const country = await inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    return workspaceCountryOf(transaction, actor.workspaceId);
  });
  if (!country) throw new WorkspaceCountryMissing();
  const data = await fetchHarvest({ token, accountId }).catch((error: unknown) => {
    if (error instanceof HarvestCredentialsRefused) throw new InvalidInput<keyof HarvestCredentials>({ token: error.message });
    throw error;
  });
  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    await refuseWhileReadOnly(transaction, actor);
    await discardExpiredImports(transaction, actor.workspaceId);
    const [staged] = await transaction
      .insert(imports)
      .values({ workspaceId: actor.workspaceId, userId: actor.userId, source: "harvest", tool: toolOf("harvest", data), stagedData: data })
      .returning({ id: imports.id, source: imports.source, stagedAt: imports.stagedAt });
    return previewOf(transaction, actor, stagedImport(staged!, data));
  });
}
