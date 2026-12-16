import { todayInUtc } from "../calendar-date";
import { inWorkspace, projectRates, projects, type Database } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import { refuseUnlessAdmin } from "../identity/admins-only";
import type { Actor } from "../identity/identity";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { lockClientAgainstCurrencyChange } from "./client";
import { startsOnProblem } from "./project-rate";
import { clientCurrencyProblem, hourlyRateColumns, hourlyRateProblem, isUuid, selectProjects, type Money } from "./project";

export interface NewProject {
  clientId: string;
  name: string;
  hourlyRate: Money;
  startsOn?: string | undefined;
}

export async function addProject(database: Database, actor: Actor, input: NewProject) {
  refuseUnlessAdmin(actor, "projects");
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
    const client = await lockClientAgainstCurrencyChange(transaction, actor.workspaceId, input.clientId);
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
    await recordAudit(transaction, actor, {
      action: "project.added",
      subjectId: added!.id,
      before: null,
      after: { clientId: client.id, name, hourlyRate: input.hourlyRate, startsOn },
    });
    const [project] = await selectProjects(transaction, actor.workspaceId, added!.id);
    return project!;
  });
}
