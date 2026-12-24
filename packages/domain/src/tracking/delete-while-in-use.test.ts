import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, sql } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { clientsWithDetails, projectsWithRates } from "../../test/admin-view";
import { testIdentityOptions } from "../../test/identity";
import { whileFirstIsHalfway } from "../../test/locks";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectRate } from "./add-project-rate";
import { addTimeEntry } from "./add-time-entry";
import { ClientInUse } from "./client-in-use";
import { deleteClient } from "./delete-client";
import { deleteProject } from "./delete-project";
import { confirmImport } from "./import/confirm-import";
import { stageCsvImport } from "./import/csv/stage-csv-import";
import { listTimeEntries } from "./list-time-entries";
import { ProjectInUse } from "./project-in-use";
import { ProjectNotFound } from "./project-not-found";
import { startTimer } from "./start-timer";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const hourlyRate = { amount: 9500, currency: "EUR" as const };

let owner: Actor;
let clientId: string;
let projectId: string;

beforeEach(async () => {
  ({ actor: owner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }));
  clientId = (await addClient(database, owner, acme)).id;
  projectId = (await addProject(database, owner, { clientId, name: "Website", hourlyRate })).id;
});

const workspaceOfChanges = () => sql`select id from workspaces where id = ${owner.workspaceId} for update`;
const ratesOfProject = () => sql`select id from project_rates where project_id = ${projectId} for update`;

describe("deleting a project while something is added to it", () => {
  it.each([
    ["a time entry", () => addTimeEntry(database, owner, { projectId, date: "2026-12-04", duration: "1" })],
    ["a timer", () => startTimer(database, owner, { projectId, date: "2026-12-04" })],
  ])("refuses %s as if the project never was", async (_, add) => {
    const { first, second } = await whileFirstIsHalfway(database, owner, ratesOfProject(), () => deleteProject(database, owner, projectId), add);

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: { fields: { projectId: "A time entry needs a project." } } });
    expect(await projectsWithRates(database, owner)).toEqual([]);
    expect(await listTimeEntries(database, owner)).toEqual([]);
  });

  it("refuses a new rate as if the project never was", async () => {
    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      ratesOfProject(),
      () => deleteProject(database, owner, projectId),
      () => addProjectRate(database, owner, projectId, { hourlyRate, startsOn: "2026-12-01" }),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: new ProjectNotFound() });
  });

  it("makes the project again for an import that matched it", async () => {
    await updateWorkspaceSettings(database, owner, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
    const file = "Date;Client;Project;Hours\r\n2026-12-04;Acme;Website;1";
    const staged = await stageCsvImport(database, owner, { file, tool: "Timely", mapping: { date: "Date", client: "Client", project: "Project", duration: "Hours" } });

    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      ratesOfProject(),
      () => deleteProject(database, owner, projectId),
      () => confirmImport(database, owner, staged.id),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "fulfilled", value: { counts: { clients: { matched: 1 }, projects: { new: 1 }, timeEntries: { new: 1 } } } });
  });

  it("refuses the deletion when the time entry was first", async () => {
    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      workspaceOfChanges(),
      () => addTimeEntry(database, owner, { projectId, date: "2026-12-04", duration: "1" }),
      () => deleteProject(database, owner, projectId),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: new ProjectInUse({ time: true, invoices: false }) });
    expect((await projectsWithRates(database, owner))[0]!.rates).toHaveLength(1);
  });
});

describe("deleting a client while a project is added to it", () => {
  it("refuses the project as if the client never was", async () => {
    await deleteProject(database, owner, projectId);

    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      workspaceOfChanges(),
      () => deleteClient(database, owner, clientId),
      () => addProject(database, owner, { clientId, name: "Portal", hourlyRate }),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: { fields: { clientId: "A project needs a client." } } });
    expect(await clientsWithDetails(database, owner)).toEqual([]);
  });

  it("refuses the deletion when the project was first", async () => {
    await deleteProject(database, owner, projectId);

    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      workspaceOfChanges(),
      () => addProject(database, owner, { clientId, name: "Portal", hourlyRate }),
      () => deleteClient(database, owner, clientId),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: new ClientInUse({ projects: true, invoices: false }) });
  });
});
