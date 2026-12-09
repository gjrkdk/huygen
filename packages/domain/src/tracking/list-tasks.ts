import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { selectTasks } from "./task";

export function listTasks(database: Database, actor: Actor) {
  return inWorkspace(database, actor.workspaceId, (transaction) => selectTasks(transaction, actor.workspaceId));
}
