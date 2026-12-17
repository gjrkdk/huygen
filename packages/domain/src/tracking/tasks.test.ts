import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { addTask } from "./add-task";
import { archiveTask, unarchiveTask } from "./archive-task";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addTimeEntry } from "./add-time-entry";
import { changeProjectTasks } from "./change-project-tasks";
import { changeTask } from "./change-task";
import { deleteTask } from "./delete-task";
import { listProjects } from "./list-projects";
import { TaskInUse } from "./task-in-use";
import { listTasks } from "./list-tasks";
import { TaskNotFound } from "./task-not-found";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

let ours: Actor;
let theirs: Actor;

beforeAll(async () => {
  ours = await signUp();
  theirs = await signUp();
});

describe("addTask", () => {
  it("adds a task with a name and a billable flag", async () => {
    const task = await addTask(database, ours, { name: " Development ", billable: true });

    expect(task).toEqual({ id: expect.any(String), name: "Development", billable: true, archived: false });
    expect(await listTasks(database, ours)).toContainEqual(task);
  });

  it.each(["", "   "])("refuses a task with the name %j", async (name) => {
    expect(await invalidFieldsOf(addTask(database, ours, { name, billable: true }))).toEqual({
      name: "A task needs a name.",
    });
  });
});

describe("listTasks", () => {
  it("starts empty and lists the tasks of the workspace by name", async () => {
    const workspace = await signUp();
    expect(await listTasks(database, workspace)).toEqual([]);

    await addTask(database, workspace, { name: "Meeting", billable: false });
    await addTask(database, workspace, { name: "Design", billable: true });

    expect((await listTasks(database, workspace)).map(({ name, billable }) => [name, billable])).toEqual([
      ["Design", true],
      ["Meeting", false],
    ]);
  });

  it("does not show the tasks of another workspace", async () => {
    const secret = await addTask(database, theirs, { name: "Theirs only", billable: true });

    expect((await listTasks(database, ours)).map((task) => task.id)).not.toContain(secret.id);
    expect(await listTasks(database, theirs)).toContainEqual(secret);
  });
});

describe("changeTask", () => {
  it("renames a task and changes its billable flag", async () => {
    const task = await addTask(database, ours, { name: "Meetings", billable: true });

    const renamed = await changeTask(database, ours, task.id, { name: " Meeting " });
    const unbillable = await changeTask(database, ours, task.id, { billable: false });

    expect(renamed).toEqual({ ...task, name: "Meeting" });
    expect(unbillable).toEqual({ ...task, name: "Meeting", billable: false });
    expect(await listTasks(database, ours)).toContainEqual(unbillable);
  });

  it("refuses an empty name and leaves the task as it was", async () => {
    const task = await addTask(database, ours, { name: "Design", billable: true });

    expect(await invalidFieldsOf(changeTask(database, ours, task.id, { name: " " }))).toEqual({
      name: "A task needs a name.",
    });
    expect(await listTasks(database, ours)).toContainEqual(task);
  });

  it("does not change a task of another workspace", async () => {
    const secret = await addTask(database, theirs, { name: "Secret", billable: true });

    await expect(changeTask(database, ours, secret.id, { billable: false })).rejects.toThrow(new TaskNotFound());
    expect(await listTasks(database, theirs)).toContainEqual(secret);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the task %j", async (id) => {
    await expect(changeTask(database, ours, id, { billable: false })).rejects.toThrow(new TaskNotFound());
  });
});

describe("archiveTask", () => {
  it("archives a task, which is then listed after the tasks in use, and unarchives it", async () => {
    const workspace = await signUp();
    const design = await addTask(database, workspace, { name: "Design", billable: true });
    const meeting = await addTask(database, workspace, { name: "Meeting", billable: false });

    const archived = await archiveTask(database, workspace, design.id);

    expect(archived).toEqual({ ...design, archived: true });
    expect(await listTasks(database, workspace)).toEqual([meeting, archived]);
    const unarchived = await unarchiveTask(database, workspace, design.id);
    expect(unarchived).toEqual(design);
    expect(await listTasks(database, workspace)).toEqual([design, meeting]);
  });

  it("neither archives nor unarchives a task of another workspace", async () => {
    const secret = await addTask(database, theirs, { name: "Secret", billable: true });

    await expect(archiveTask(database, ours, secret.id)).rejects.toThrow(new TaskNotFound());
    await expect(unarchiveTask(database, ours, secret.id)).rejects.toThrow(new TaskNotFound());
    expect(await listTasks(database, theirs)).toContainEqual(secret);
  });

  it.each(["not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the task %j", async (id) => {
    await expect(archiveTask(database, ours, id)).rejects.toThrow(new TaskNotFound());
    await expect(unarchiveTask(database, ours, id)).rejects.toThrow(new TaskNotFound());
  });
});

describe("deleteTask", () => {
  async function projectWith(actor: Actor, taskId: string) {
    const client = await addClient(database, actor, {
      name: "Acme",
      street: "Keizersgracht 1",
      postalCode: "1015 CJ",
      city: "Amsterdam",
      country: "NL",
    });
    const project = await addProject(database, actor, {
      clientId: client.id,
      name: "Website",
      hourlyRate: { amount: 9550, currency: "EUR" },
    });
    await changeProjectTasks(database, actor, project.id, [taskId]);
    return project;
  }

  it("deletes a task that no time entry uses, also from the projects it was available on", async () => {
    const workspace = await signUp();
    const task = await addTask(database, workspace, { name: "Typo", billable: true });
    await projectWith(workspace, task.id);

    await deleteTask(database, workspace, task.id);

    expect(await listTasks(database, workspace)).toEqual([]);
    expect((await listProjects(database, workspace)).map((project) => project.tasks)).toEqual([[]]);
  });

  it("refuses to delete a task that a time entry uses, archived or not", async () => {
    const workspace = await signUp();
    const task = await addTask(database, workspace, { name: "Design", billable: true });
    const project = await projectWith(workspace, task.id);
    await addTimeEntry(database, workspace, { projectId: project.id, taskId: task.id, date: "2026-12-04", duration: "1" });

    await expect(deleteTask(database, workspace, task.id)).rejects.toThrow(new TaskInUse());
    const archived = await archiveTask(database, workspace, task.id);
    await expect(deleteTask(database, workspace, task.id)).rejects.toThrow(new TaskInUse());
    expect(await listTasks(database, workspace)).toEqual([archived]);
  });

  it("does not delete a task of another workspace", async () => {
    const secret = await addTask(database, theirs, { name: "Secret", billable: true });

    await expect(deleteTask(database, ours, secret.id)).rejects.toThrow(new TaskNotFound());
    expect(await listTasks(database, theirs)).toContainEqual(secret);
  });

  it.each(["not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the task %j", async (id) => {
    await expect(deleteTask(database, ours, id)).rejects.toThrow(new TaskNotFound());
  });
});

describe("the audit log of a task", () => {
  it("records who added, changed, archived, unarchived and deleted a task, with the values before and after", async () => {
    const task = await addTask(database, ours, { name: "Support", billable: true });
    await changeTask(database, ours, task.id, { name: "Helpdesk", billable: false });
    await archiveTask(database, ours, task.id);
    await unarchiveTask(database, ours, task.id);
    await deleteTask(database, ours, task.id);

    const support = { name: "Support", billable: true, archived: false };
    const helpdesk = { name: "Helpdesk", billable: false, archived: false };
    const archived = { ...helpdesk, archived: true };
    expect(await listAuditRecords(database, ours, task.id)).toEqual(
      [
        ["task.added", null, support],
        ["task.changed", support, helpdesk],
        ["task.archived", helpdesk, archived],
        ["task.unarchived", archived, helpdesk],
        ["task.deleted", { ...helpdesk, taskRates: [] }, null],
      ].map(([action, before, after]) => ({
        action,
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: task.id,
        before,
        after,
      })),
    );
  });
});
