import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { selectProjects } from "./project";

export function listProjects(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, (transaction) => selectProjects(transaction, actor.workspaceId));
}
