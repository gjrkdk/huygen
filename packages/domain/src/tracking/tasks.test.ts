import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity, type Actor } from "../identity/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { addTask } from "./add-task";
import { changeTask } from "./change-task";
import { listTasks } from "./list-tasks";
import { TaskNotFound } from "./task-not-found";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

function signUp() {
  return identity
    .signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })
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

    expect(task).toEqual({ id: expect.any(String), name: "Development", billable: true });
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

describe("the audit log of a task", () => {
  it("records who added and changed a task, with the values before and after", async () => {
    const task = await addTask(database, ours, { name: "Support", billable: true });
    await changeTask(database, ours, task.id, { name: "Helpdesk", billable: false });

    expect(await listAuditRecords(database, ours, task.id)).toEqual([
      {
        action: "task.added",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: task.id,
        before: null,
        after: { name: "Support", billable: true },
      },
      {
        action: "task.changed",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: task.id,
        before: { name: "Support", billable: true },
        after: { name: "Helpdesk", billable: false },
      },
    ]);
  });
});
