import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf } from "../../test/members";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { addTask } from "./add-task";
import { addTaskRate } from "./add-task-rate";
import { archiveTask, unarchiveTask } from "./archive-task";
import { changeClient } from "./change-client";
import { changeProjectTasks } from "./change-project-tasks";
import { changeTask } from "./change-task";
import { checkClientVat } from "./check-client-vat";
import { previewClientCurrencyChange } from "./client-currency";
import { deleteTask } from "./delete-task";
import { addTimeEntry } from "./add-time-entry";
import { changeTimeEntry } from "./change-time-entry";
import { deleteTimeEntry } from "./delete-time-entry";
import { getTimer } from "./get-timer";
import { getWeek } from "./get-week";
import { listClients } from "./list-clients";
import { listTimeEntries } from "./list-time-entries";
import { startTimer } from "./start-timer";
import { stopTimer } from "./stop-timer";
import { TimeEntryNotFound } from "./time-entry-not-found";
import { listUnbilledTime, summariseTime } from "./time-overview";
import { listProjects } from "./list-projects";
import type { CheckVat } from "./vat-check";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

const neverCalled: CheckVat = () => {
  throw new Error("A member's refusal comes before any VAT check.");
};

let owner: Actor;
let member: Actor;
let clientId: string;
let projectId: string;
let taskId: string;

beforeAll(async () => {
  owner = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
  member = await colleagueOf(database, identity, owner);
  clientId = (await addClient(database, owner, acme)).id;
  projectId = (await addProject(database, owner, { clientId, name: "Portal", hourlyRate: euros(9500) })).id;
  taskId = (await addTask(database, owner, { name: "Design", billable: true })).id;
  await changeProjectTasks(database, owner, projectId, [taskId]);
});

describe("a member", () => {
  it.each([
    ["add a client", "Only the owner and admins add or change clients.", () => addClient(database, member, acme)],
    ["change a client", "Only the owner and admins add or change clients.", () => changeClient(database, member, clientId, { ...acme, name: "Acme BV" })],
    ["check a client's VAT number", "Only the owner and admins add or change clients.", () => checkClientVat(database, member, clientId, neverCalled)],
    ["preview a change of a client's currency", "Only the owner and admins add or change clients.", () => previewClientCurrencyChange(database, member, clientId)],
    ["add a project", "Only the owner and admins add or change projects and their rates.", () => addProject(database, member, { clientId, name: "Intranet", hourlyRate: euros(9500) })],
    ["add a project rate", "Only the owner and admins add or change projects and their rates.", () => addProjectRate(database, member, projectId, { hourlyRate: euros(10000) })],
    ["change the tasks of a project", "Only the owner and admins add or change projects and their rates.", () => changeProjectTasks(database, member, projectId, [])],
    ["add a task", "Only the owner and admins add or change tasks.", () => addTask(database, member, { name: "Research", billable: true })],
    ["change a task", "Only the owner and admins add or change tasks.", () => changeTask(database, member, taskId, { name: "Visual design" })],
    ["archive a task", "Only the owner and admins add or change tasks.", () => archiveTask(database, member, taskId)],
    ["unarchive a task", "Only the owner and admins add or change tasks.", () => unarchiveTask(database, member, taskId)],
    ["delete a task", "Only the owner and admins add or change tasks.", () => deleteTask(database, member, taskId)],
    ["add a task rate", "Only the owner and admins add or change projects and their rates.", () => addTaskRate(database, member, projectId, taskId, { hourlyRate: euros(12000) })],
  ])("cannot %s", async (_, message, act) => {
    await expect(act()).rejects.toThrow(new Forbidden(message));
  });

  it("reads the projects with their client and tasks, without rates", async () => {
    expect(await listProjects(database, member)).toEqual([
      {
        id: projectId,
        name: "Portal",
        client: { id: clientId, name: "Acme" },
        tasks: [{ id: taskId, name: "Design", billable: true, archived: false }],
      },
    ]);
  });

  it("reads the clients by name only", async () => {
    expect(await listClients(database, member)).toEqual([{ id: clientId, name: "Acme" }]);
  });

  it("logs time and reads it back without a rate", async () => {
    const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const loggingOwner = actor;
    const loggingMember = await colleagueOf(database, identity, loggingOwner);
    const client = await addClient(database, loggingOwner, acme);
    const project = await addProject(database, loggingOwner, { clientId: client.id, name: "Portal", hourlyRate: euros(9500) });

    const logged = await addTimeEntry(database, loggingMember, { projectId: project.id, date: "2026-12-14", duration: "1:30" });
    const [day] = await listTimeEntries(database, loggingMember);
    const week = await getWeek(database, loggingMember, "2026-12-14");

    expect(logged).not.toHaveProperty("hourlyRate");
    expect(day!.entries).toEqual([logged]);
    expect(week.rows[0]!.cells[0]!.totalMinutes).toBe(90);
    expect(JSON.stringify(week)).not.toContain("9500");
  });

  it("uses a timer of their own that shows no rate", async () => {
    const running = await startTimer(database, member, { projectId, date: "2026-12-15" });

    expect(running).not.toHaveProperty("hourlyRate");
    expect(await getTimer(database, member)).not.toHaveProperty("hourlyRate");
    expect(await getTimer(database, owner)).toBeNull();
    expect(await stopTimer(database, member)).not.toHaveProperty("hourlyRate");
  });

  it("reads, changes and deletes only their own time", async () => {
    const ownersEntry = await addTimeEntry(database, owner, { projectId, date: "2026-12-14", duration: "2:00" });
    const change = { projectId, date: "2026-12-14", duration: "0:15" };

    expect((await listTimeEntries(database, member)).flatMap((day) => day.entries).map(({ id }) => id)).not.toContain(ownersEntry.id);
    await expect(changeTimeEntry(database, member, ownersEntry.id, change)).rejects.toThrow(TimeEntryNotFound);
    await expect(deleteTimeEntry(database, member, ownersEntry.id)).rejects.toThrow(TimeEntryNotFound);
    expect((await listTimeEntries(database, owner)).flatMap((day) => day.entries).map(({ id }) => id)).toContain(ownersEntry.id);
  });

  it("changes their own time and gets it back without a rate", async () => {
    const logged = await addTimeEntry(database, member, { projectId, date: "2026-12-10", duration: "1:00" });

    const changed = await changeTimeEntry(database, member, logged.id, { projectId, taskId, date: "2026-12-11", duration: "2:00" });

    expect(changed).toMatchObject({ date: "2026-12-11", durationMinutes: 120 });
    expect(changed).not.toHaveProperty("hourlyRate");
  });

  it("sums only their own time, without amounts", async () => {
    const { actor: summingOwner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    const summingMember = await colleagueOf(database, identity, summingOwner);
    const client = await addClient(database, summingOwner, acme);
    const project = await addProject(database, summingOwner, { clientId: client.id, name: "Portal", hourlyRate: euros(9500) });
    await addTimeEntry(database, summingOwner, { projectId: project.id, date: "2026-12-14", duration: "3:00" });
    await addTimeEntry(database, summingMember, { projectId: project.id, date: "2026-12-14", duration: "1:00" });

    const summary = await summariseTime(database, summingMember, { from: "2026-12-01", to: "2026-12-31" });

    expect(summary).toEqual({
      period: { from: "2026-12-01", to: "2026-12-31" },
      minutes: 60,
      billableMinutes: 60,
      clients: [
        {
          client: { id: client.id, name: "Acme" },
          minutes: 60,
          billableMinutes: 60,
          projects: [{ project: { id: project.id, name: "Portal" }, minutes: 60, billableMinutes: 60 }],
        },
      ],
    });
    expect((await summariseTime(database, summingOwner, { from: "2026-12-01", to: "2026-12-31" })).minutes).toBe(240);
  });

  it("cannot list the unbilled time that drafts would take", async () => {
    await expect(listUnbilledTime(database, member)).rejects.toThrow(new Forbidden("Only the owner and admins work with invoices."));
  });
});

describe("an admin", () => {
  it("keeps managing clients, projects, tasks and rates and seeing the rates", async () => {
    const admin = await colleagueOf(database, identity, owner, "admin");

    const client = await addClient(database, admin, { ...acme, name: "Initech" });
    const project = await addProject(database, admin, { clientId: client.id, name: "Intranet", hourlyRate: euros(8000) });
    const task = await addTask(database, admin, { name: "Support", billable: true });
    await changeProjectTasks(database, admin, project.id, [task.id]);
    await addTaskRate(database, admin, project.id, task.id, { hourlyRate: euros(9000), startsOn: "2026-12-01" });
    const logged = await addTimeEntry(database, admin, { projectId: project.id, taskId: task.id, date: "2026-12-14", duration: "1:00" });

    expect(logged.hourlyRate).toEqual(euros(9000));
    expect((await listProjects(database, admin)).find(({ id }) => id === project.id)).toMatchObject({ hourlyRate: euros(8000) });
    expect((await listClients(database, admin)).find(({ id }) => id === client.id)).toMatchObject({ street: acme.street });
    expect((await summariseTime(database, admin, { from: "2026-12-14", to: "2026-12-14", projectId: project.id })).amounts).toEqual([euros(9000)]);
  });
});
