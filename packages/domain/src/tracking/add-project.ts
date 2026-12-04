import { and, clients, eq, inWorkspace, projects, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { InvalidProject } from "./invalid-project";
import { isUuid, selectProjects, validatedHourlyRate, type Money } from "./project";

export interface NewProject {
  clientId: string;
  name: string;
  hourlyRate: Money;
}

export async function addProject(database: Database, actor: Actor, input: NewProject) {
  const name = input.name.trim();
  if (!name) throw new InvalidProject("A project needs a name.");
  const hourlyRate = validatedHourlyRate(input.hourlyRate);
  const noClient = new InvalidProject("A project needs a client.");
  if (!isUuid(input.clientId)) throw noClient;

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [client] = await transaction
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, input.clientId)));
    if (!client) throw noClient;
    const [added] = await transaction
      .insert(projects)
      .values({
        workspaceId: actor.workspaceId,
        clientId: client.id,
        name,
        hourlyRateAmount: hourlyRate.amount,
        hourlyRateCurrency: hourlyRate.currency,
      })
      .returning({ id: projects.id });
    const [project] = await selectProjects(transaction, actor.workspaceId, added!.id);
    return project!;
  });
}
