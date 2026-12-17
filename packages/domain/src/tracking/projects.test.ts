import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { listProjects } from "./list-projects";
import { ProjectNotFound } from "./project-not-found";
import { todayInUtc } from "../calendar-date";
import { listAuditRecords } from "../audit/list-audit-records";
import { addTask } from "./add-task";
import { changeProjectTasks } from "./change-project-tasks";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

let ours: Actor;
let theirs: Actor;
let acme: { id: string; name: string };

beforeAll(async () => {
  ours = await signUp();
  theirs = await signUp();
  acme = await addClient(database, ours, { name: "Acme", ...address });
});

function website() {
  return { clientId: acme.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" as const } };
}

describe("addProject", () => {
  it("adds a project to a client with an hourly rate in cents", async () => {
    const project = await addProject(database, ours, website());

    expect(project).toEqual({
      id: expect.any(String),
      name: "Website",
      client: { id: acme.id, name: "Acme" },
      billingMode: "project",
      hourlyRate: { amount: 9550, currency: "EUR" },
      rates: [{ hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: todayInUtc() }],
      taskRates: [],
      memberRates: [],
      tasks: [],
    });
    expect(await listProjects(database, ours)).toContainEqual(project);
  });

  it("starts the first rate on the date the client sends as today", async () => {
    const project = await addProject(database, ours, { ...website(), startsOn: "2026-12-10" });

    expect(project.rates).toEqual([{ hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: "2026-12-10" }]);
  });

  it("refuses a first rate without a valid start date", async () => {
    expect(await invalidFieldsOf(addProject(database, ours, { ...website(), startsOn: "2026-02-30" }))).toEqual({
      startsOn: "A rate needs a start date, such as 2026-12-04.",
    });
  });

  it.each(["", "   "])("refuses a project with the name %j", async (name) => {
    expect(await invalidFieldsOf(addProject(database, ours, { ...website(), name }))).toEqual({
      name: "A project needs a name.",
    });
  });

  it("refuses a project without a client", async () => {
    expect(await invalidFieldsOf(addProject(database, ours, { ...website(), clientId: "" }))).toEqual({
      clientId: "A project needs a client.",
    });
  });

  it("refuses a project for a client of another workspace", async () => {
    const theirClient = await addClient(database, theirs, { name: "Theirs", ...address });

    expect(await invalidFieldsOf(addProject(database, ours, { ...website(), clientId: theirClient.id }))).toEqual({
      clientId: "A project needs a client.",
    });
  });

  it("refuses a negative hourly rate", async () => {
    expect(
      await invalidFieldsOf(addProject(database, ours, { ...website(), hourlyRate: { amount: -1, currency: "EUR" } })),
    ).toEqual({ hourlyRate: "An hourly rate cannot be negative." });
  });

  it("refuses an hourly rate that is not a whole number of cents", async () => {
    expect(
      await invalidFieldsOf(addProject(database, ours, { ...website(), hourlyRate: { amount: 95.5, currency: "EUR" } })),
    ).toEqual({ hourlyRate: "An hourly rate is a whole number in the smallest unit of its currency, such as cents." });
  });

  it("refuses every invalid field at once, each with its own message", async () => {
    expect(
      await invalidFieldsOf(addProject(database, ours, { clientId: "", name: "", hourlyRate: { amount: -1, currency: "EUR" } })),
    ).toEqual({
      clientId: "A project needs a client.",
      name: "A project needs a name.",
      hourlyRate: "An hourly rate cannot be negative.",
    });
  });

  it("accepts an hourly rate of zero", async () => {
    const project = await addProject(database, ours, { ...website(), hourlyRate: { amount: 0, currency: "EUR" } });

    expect(project.hourlyRate).toEqual({ amount: 0, currency: "EUR" });
  });
});

describe("listProjects", () => {
  it("lists the projects of the workspace by name, each with its client", async () => {
    const workspace = await signUp();
    const globex = await addClient(database, workspace, { name: "Globex", ...address });
    await addProject(database, workspace, {
      clientId: globex.id,
      name: "Zeta",
      hourlyRate: { amount: 100, currency: "EUR" },
    });
    await addProject(database, workspace, {
      clientId: globex.id,
      name: "Alpha",
      hourlyRate: { amount: 200, currency: "EUR" },
    });

    const projects = await listProjects(database, workspace);

    expect(projects.map(({ name, client }) => [name, client.name])).toEqual([
      ["Alpha", "Globex"],
      ["Zeta", "Globex"],
    ]);
  });

  it("does not show the projects of another workspace", async () => {
    const theirClient = await addClient(database, theirs, { name: "Theirs", ...address });
    const secret = await addProject(database, theirs, { ...website(), clientId: theirClient.id });

    expect((await listProjects(database, ours)).map((project) => project.id)).not.toContain(secret.id);
    expect(await listProjects(database, theirs)).toContainEqual(secret);
  });
});

describe("addProjectRate", () => {
  it("gives a project a new rate from today by default, which replaces a rate that also starts today", async () => {
    const project = await addProject(database, ours, website());

    const changed = await addProjectRate(database, ours, project.id, {
      hourlyRate: { amount: 11000, currency: "EUR" },
    });

    expect(changed).toEqual({
      ...project,
      hourlyRate: { amount: 11000, currency: "EUR" },
      rates: [{ hourlyRate: { amount: 11000, currency: "EUR" }, startsOn: todayInUtc() }],
    });
    expect(await listProjects(database, ours)).toContainEqual(changed);
  });

  it("lists the rate history newest first, and keeps today's rate as the project's rate", async () => {
    const project = await addProject(database, ours, website());

    await addProjectRate(database, ours, project.id, {
      hourlyRate: { amount: 8000, currency: "EUR" },
      startsOn: "2026-01-01",
    });
    const changed = await addProjectRate(database, ours, project.id, {
      hourlyRate: { amount: 20000, currency: "EUR" },
      startsOn: "2999-01-01",
    });

    expect(changed.hourlyRate).toEqual({ amount: 9550, currency: "EUR" });
    expect(changed.rates).toEqual([
      { hourlyRate: { amount: 20000, currency: "EUR" }, startsOn: "2999-01-01" },
      { hourlyRate: { amount: 9550, currency: "EUR" }, startsOn: todayInUtc() },
      { hourlyRate: { amount: 8000, currency: "EUR" }, startsOn: "2026-01-01" },
    ]);
  });

  it("refuses a negative hourly rate and an invalid start date", async () => {
    const project = await addProject(database, ours, website());

    expect(
      await invalidFieldsOf(
        addProjectRate(database, ours, project.id, {
          hourlyRate: { amount: -100, currency: "EUR" },
          startsOn: "2026-02-30",
        }),
      ),
    ).toEqual({
      hourlyRate: "An hourly rate cannot be negative.",
      startsOn: "A rate needs a start date, such as 2026-12-04.",
    });
    expect(await listProjects(database, ours)).toContainEqual(project);
  });

  it("does not change a project of another workspace", async () => {
    const theirClient = await addClient(database, theirs, { name: "Theirs", ...address });
    const secret = await addProject(database, theirs, { ...website(), clientId: theirClient.id });

    await expect(
      addProjectRate(database, ours, secret.id, { hourlyRate: { amount: 1, currency: "EUR" } }),
    ).rejects.toThrow(ProjectNotFound);
    expect(await listProjects(database, theirs)).toContainEqual(secret);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the project %j", async (id) => {
    await expect(addProjectRate(database, ours, id, { hourlyRate: { amount: 1, currency: "EUR" } })).rejects.toThrow(
      ProjectNotFound,
    );
  });
});

describe("changeProjectTasks", () => {
  it("makes the chosen tasks of the workspace available on a project, by name", async () => {
    const project = await addProject(database, ours, website());
    const meeting = await addTask(database, ours, { name: "Meeting", billable: false });
    const design = await addTask(database, ours, { name: "Design", billable: true });
    await addTask(database, ours, { name: "Not chosen", billable: true });

    const changed = await changeProjectTasks(database, ours, project.id, [meeting.id, design.id, meeting.id]);

    expect(changed).toEqual({ ...project, tasks: [design, meeting] });
    expect(await listProjects(database, ours)).toContainEqual(changed);
  });

  it("replaces the available tasks, and can leave none", async () => {
    const project = await addProject(database, ours, website());
    const design = await addTask(database, ours, { name: "Design", billable: true });
    const development = await addTask(database, ours, { name: "Development", billable: true });
    await changeProjectTasks(database, ours, project.id, [design.id]);

    expect((await changeProjectTasks(database, ours, project.id, [development.id])).tasks).toEqual([development]);
    expect((await changeProjectTasks(database, ours, project.id, [])).tasks).toEqual([]);
  });

  it.each([["not-a-uuid"], ["00000000-0000-0000-0000-000000000000"]])(
    "refuses the task %j and leaves the project's tasks as they were",
    async (taskId) => {
      const project = await addProject(database, ours, website());
      const design = await addTask(database, ours, { name: "Design", billable: true });
      await changeProjectTasks(database, ours, project.id, [design.id]);

      expect(await invalidFieldsOf(changeProjectTasks(database, ours, project.id, [design.id, taskId]))).toEqual({
        taskIds: "Choose tasks of this workspace.",
      });
      expect(await listProjects(database, ours)).toContainEqual({ ...project, tasks: [design] });
    },
  );

  it("refuses a task of another workspace", async () => {
    const project = await addProject(database, ours, website());
    const secret = await addTask(database, theirs, { name: "Secret", billable: true });

    expect(await invalidFieldsOf(changeProjectTasks(database, ours, project.id, [secret.id]))).toEqual({
      taskIds: "Choose tasks of this workspace.",
    });
  });

  it("does not change a project of another workspace", async () => {
    const theirClient = await addClient(database, theirs, { name: "Theirs", ...address });
    const secret = await addProject(database, theirs, { ...website(), clientId: theirClient.id });

    await expect(changeProjectTasks(database, ours, secret.id, [])).rejects.toThrow(ProjectNotFound);
    await expect(changeProjectTasks(database, ours, "not-a-uuid", [])).rejects.toThrow(ProjectNotFound);
  });

  it("records the tasks before and after in the audit log", async () => {
    const project = await addProject(database, ours, website());
    const design = await addTask(database, ours, { name: "Design", billable: true });
    const meeting = await addTask(database, ours, { name: "Meeting", billable: false });
    await changeProjectTasks(database, ours, project.id, [design.id]);
    await changeProjectTasks(database, ours, project.id, [meeting.id, design.id]);

    expect(await listAuditRecords(database, ours, project.id)).toEqual([
      {
        action: "project.added",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: project.id,
        before: null,
        after: expect.objectContaining({ clientId: project.client.id, name: project.name }),
      },
      {
        action: "project.tasks_changed",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: project.id,
        before: { taskIds: [] },
        after: { taskIds: [design.id] },
      },
      {
        action: "project.tasks_changed",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: project.id,
        before: { taskIds: [design.id] },
        after: { taskIds: [design.id, meeting.id].sort() },
      },
    ]);
  });
});
