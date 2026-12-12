import { todayInUtc } from "../calendar-date";
import { and, clients, eq, inWorkspace, projectRates, projects, type Database } from "@huygen/db";
import type { Actor } from "../identity/identity";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { startsOnProblem } from "./project-rate";
import { clientCurrencyProblem, hourlyRateColumns, hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";

export interface NewProject {
  clientId: string;
  name: string;
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export async function addProject(database: Database, actor: Actor, input: NewProject) {
  const name = input.name.trim();
  const startsOn = input.startsOn ?? todayInUtc();
  const noClient = "A project needs a client.";
  rejectInvalid<keyof NewProject>({
    clientId: isUuid(input.clientId) ? undefined : noClient,
    name: name ? undefined : "A project needs a name.",
    hourlyRate: hourlyRateProblem(input.hourlyRate),
    startsOn: startsOnProblem(startsOn),
  });

  return inWorkspace(database, actor.workspaceId, async (transaction) => {
    const [client] = await transaction
      .select({ id: clients.id, currency: clients.currency })
      .from(clients)
      .where(and(eq(clients.workspaceId, actor.workspaceId), eq(clients.id, input.clientId)));
    if (!client) throw new InvalidInput<keyof NewProject>({ clientId: noClient });
    rejectInvalid<keyof NewProject>({ hourlyRate: clientCurrencyProblem(input.hourlyRate, client.currency) });
    const [added] = await transaction
      .insert(projects)
      .values({
        workspaceId: actor.workspaceId,
        clientId: client.id,
        name,
      })
      .returning({ id: projects.id });
    await transaction.insert(projectRates).values({
      workspaceId: actor.workspaceId,
      projectId: added!.id,
      startsOn,
      ...hourlyRateColumns(input.hourlyRate),
    });
    const [project] = await selectProjects(transaction, actor.workspaceId, added!.id);
    return project!;
  });
}
