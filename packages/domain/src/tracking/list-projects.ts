import { inWorkspace, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { seesRates } from "../identity/roles";
import { projectWithoutRates, selectProjects, type ListedProject } from "./project";

export async function listProjects(database: Database, actor: Actor): Promise<ListedProject[]> {
  const projects = await inWorkspace(database, actor.workspaceId, (transaction) => selectProjects(transaction, actor.workspaceId));
  return seesRates(actor) ? projects : projects.map(projectWithoutRates);
}
