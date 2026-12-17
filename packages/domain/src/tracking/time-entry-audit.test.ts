import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addTimeEntry } from "./add-time-entry";
import { addProjectRate } from "./add-project-rate";
import { changeTimeEntry } from "./change-time-entry";
import { deleteTimeEntry } from "./delete-time-entry";
import type { Project } from "./project";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

let ours: Actor;
let website: Project;
let intranet: Project;

beforeAll(async () => {
  ours = await signUp();
  const client = await addClient(database, ours, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  website = await addProject(database, ours, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9550, currency: "EUR" },
  });
  intranet = await addProject(database, ours, {
    clientId: client.id,
    name: "Intranet",
    hourlyRate: { amount: 8000, currency: "EUR" },
  });
});

function valuesOf(project: Project, date: string, durationMinutes: number, note: string | null) {
  return {
    userId: ours.userId,
    projectId: project.id,
    taskId: null,
    date,
    durationMinutes,
    minutesBeforeRun: 0,
    note,
    startsAt: null,
    endsAt: null,
    hourlyRate: project.hourlyRate,
  };
}

describe("the audit log of a time entry", () => {
  it("records who added, moved and deleted an entry, when, and the values before and after", async () => {
    const startedAt = Date.now();
    const entry = await addTimeEntry(database, ours, {
      projectId: website.id,
      date: "2026-12-03",
      duration: "1:30",
      note: "Kick-off",
    });
    await addProjectRate(database, ours, website.id, {
      hourlyRate: { amount: 12000, currency: "EUR" },
      startsOn: "2999-01-01",
    });
    await changeTimeEntry(database, ours, entry.id, { projectId: intranet.id, date: "2026-12-04", duration: "2" });
    await deleteTimeEntry(database, ours, entry.id);

    const records = await listAuditRecords(database, ours, entry.id);

    expect(records).toEqual([
      {
        action: "time_entry.added",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: entry.id,
        before: null,
        after: valuesOf(website, "2026-12-03", 90, "Kick-off"),
      },
      {
        action: "time_entry.changed",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: entry.id,
        before: valuesOf(website, "2026-12-03", 90, "Kick-off"),
        after: valuesOf(intranet, "2026-12-04", 120, null),
      },
      {
        action: "time_entry.deleted",
        actorUserId: ours.userId,
        occurredAt: expect.any(Date),
        subjectId: entry.id,
        before: valuesOf(intranet, "2026-12-04", 120, null),
        after: null,
      },
    ]);
    for (const record of records) expect(record.occurredAt.getTime()).toBeGreaterThanOrEqual(startedAt - 1000);
  });

  it("records nothing when a change is refused", async () => {
    const entry = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration: "1" });

    await expect(
      changeTimeEntry(database, ours, entry.id, { projectId: website.id, date: "2026-12-04", duration: "0" }),
    ).rejects.toThrow();

    expect((await listAuditRecords(database, ours, entry.id)).map((record) => record.action)).toEqual([
      "time_entry.added",
    ]);
  });

  it("does not show the records of another workspace", async () => {
    const entry = await addTimeEntry(database, ours, { projectId: website.id, date: "2026-12-04", duration: "1" });

    expect(await listAuditRecords(database, await signUp(), entry.id)).toEqual([]);
  });
});
