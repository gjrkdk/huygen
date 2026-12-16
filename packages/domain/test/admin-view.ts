import type { Database } from "@huygen/db";
import type { Actor } from "../src/identity/identity";
import type { PresentedClient } from "../src/tracking/client";
import { listClients } from "../src/tracking/list-clients";
import { listProjects } from "../src/tracking/list-projects";
import type { Project } from "../src/tracking/project";

export async function clientsWithDetails(database: Database, admin: Actor) {
  return (await listClients(database, admin)) as PresentedClient[];
}

export async function projectsWithRates(database: Database, admin: Actor) {
  return (await listProjects(database, admin)) as Project[];
}
