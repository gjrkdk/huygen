import type { Database } from "@huygen/db";
import type { Actor } from "../src/identity/identity";
import { addClient } from "../src/tracking/add-client";
import { addProject } from "../src/tracking/add-project";
import { addTask } from "../src/tracking/add-task";
import { machineOfToken, reportAgentEvent, type AgentEvent, type AgentPlace } from "../src/tracking/agent/agent-events";
import { addMachine } from "../src/tracking/agent/machines";
import { changeProjectTasks } from "../src/tracking/change-project-tasks";

export const portal: AgentPlace = { kind: "repository", id: "acme/portal", name: "acme/portal" };

export async function reportingMachine(database: Database, owner: Actor, { name = "Laptop", typesPrompts = false } = {}) {
  const { machine, token } = await addMachine(database, owner, { name, typesPrompts });
  async function report(kind: AgentEvent["kind"], localTime: string, event: Partial<AgentEvent> = {}) {
    const at = new Date(`${localTime.includes("T") ? localTime : `2026-12-22T${localTime}`}+01:00`);
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId: "one", kind, at, place: portal, branch: "main", ...event }, at);
  }
  return { machine, report };
}

export async function projectWithTask(database: Database, actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = await addProject(database, actor, { clientId: client.id, name: "Portal", hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-01" });
  const task = await addTask(database, actor, { name: "Development", billable: true });
  await changeProjectTasks(database, actor, project.id, [task.id]);
  return { projectId: project.id, taskId: task.id };
}
