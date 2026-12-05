import { and, clients, eq, inWorkspace, projects, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";

export interface NewProject {
  clientId: string;
  name: string;
  hourlyRate: Money;
}

export async function addProject(database: Database, actor: Actor, input: NewProject) {
  const name = input.name.trim();
  const noClient = "A project needs a client.";
  rejectInvalid<keyof NewProject>({
    clientId: isUuid(input.clientId) ? undefined : noClient,
    name: name ? undefined : "A project needs a name.",
    hourlyRate: hourlyRateProblem(input.hourlyRate),
  });

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [client] = await transaction
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, input.clientId)));
    if (!client) throw new InvalidInput<keyof NewProject>({ clientId: noClient });
    const [added] = await transaction
      .insert(projects)
      .values({
        workspaceId: actor.workspaceId,
        clientId: client.id,
        name,
        hourlyRateAmount: input.hourlyRate.amount,
        hourlyRateCurrency: input.hourlyRate.currency,
      })
      .returning({ id: projects.id });
    const [project] = await selectProjects(transaction, actor.workspaceId, added!.id);
    return project!;
  });
}
