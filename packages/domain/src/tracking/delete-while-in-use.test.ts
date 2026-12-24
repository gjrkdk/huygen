import { randomUUID } from "node:crypto";
import { calendarDecisions, closeDatabase, createDatabase, enterMemberUser, sql, type Transaction } from "@huygen/db";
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
import { approveAllCalendarSuggestions, approveCalendarSuggestion } from "./calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "./calendar/fake-calendar";
import { ClientInUse } from "./client-in-use";
import { deleteClient } from "./delete-client";
import { deleteProject } from "./delete-project";
import { deleteTimeEntry } from "./delete-time-entry";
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

const holdWorkspace = (transaction: Transaction) => transaction.execute(sql`select id from workspaces where id = ${owner.workspaceId} for update`);
const holdRatesOfProject = (transaction: Transaction) => transaction.execute(sql`select id from project_rates where project_id = ${projectId} for update`);

describe("deleting a project while something is added to it", () => {
  it.each([
    ["a time entry", () => addTimeEntry(database, owner, { projectId, date: "2026-12-04", duration: "1" })],
    ["a timer", () => startTimer(database, owner, { projectId, date: "2026-12-04" })],
  ])("refuses %s as if the project never was", async (_, add) => {
    const { first, second } = await whileFirstIsHalfway(database, owner, holdRatesOfProject, () => deleteProject(database, owner, projectId), add);

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: { fields: { projectId: "A time entry needs a project." } } });
    expect(await projectsWithRates(database, owner)).toEqual([]);
    expect(await listTimeEntries(database, owner)).toEqual([]);
  });

  it("refuses a new rate as if the project never was", async () => {
    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      holdRatesOfProject,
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
      holdRatesOfProject,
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
      holdWorkspace,
      () => addTimeEntry(database, owner, { projectId, date: "2026-12-04", duration: "1" }),
      () => deleteProject(database, owner, projectId),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: new ProjectInUse({ time: true, invoices: false }) });
    expect((await projectsWithRates(database, owner))[0]!.rates).toHaveLength(1);
  });
});

describe("deleting a project while suggestions are approved", () => {
  it("waits for all of them, also when one of them moves a remembered choice away from the project", async () => {
    const portal = await addProject(database, owner, { clientId, name: "Portal", hourlyRate });
    const timeZone = "Europe/Amsterdam";
    const at = (startsAt: string, endsAt: string, seriesId: string | null) => calendarEvent({ title: "Weekly", startsAt, endsAt, seriesId });
    const earlierInSeries = at("2026-12-17T08:00:00Z", "2026-12-17T09:00:00Z", "weekly");
    const earlierByTitle = at("2026-12-17T10:00:00Z", "2026-12-17T11:00:00Z", null);
    const inSeries = at("2026-12-18T08:00:00Z", "2026-12-18T09:00:00Z", "weekly");
    const byTitle = at("2026-12-18T10:00:00Z", "2026-12-18T11:00:00Z", null);
    const calendar = fakeCalendar();
    calendar.connect(owner.userId, [earlierInSeries, earlierByTitle, inSeries, byTitle]);
    const dayBefore = { date: "2026-12-17", timeZone };
    await approveCalendarSuggestion(database, owner, calendar, { ...dayBefore, eventId: earlierInSeries.id, projectId: portal.id });
    const { id } = await approveCalendarSuggestion(database, owner, calendar, { ...dayBefore, eventId: earlierByTitle.id, projectId });
    await deleteTimeEntry(database, owner, id);

    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      async (transaction) => {
        await enterMemberUser(transaction, owner.userId);
        await transaction.insert(calendarDecisions).values({ userId: owner.userId, calendar: "google", eventId: byTitle.id, decision: "approved" });
      },
      () => approveAllCalendarSuggestions(database, owner, calendar, { date: "2026-12-18", timeZone }),
      () => deleteProject(database, owner, projectId),
    );

    expect(first).toMatchObject({ status: "fulfilled", value: [{ project: { name: "Portal" } }, { project: { name: "Website" } }] });
    expect(second).toMatchObject({ status: "rejected", reason: new ProjectInUse({ time: true, invoices: false }) });
  });
});

describe("deleting a client while a project is added to it", () => {
  it("refuses the project as if the client never was", async () => {
    await deleteProject(database, owner, projectId);

    const { first, second } = await whileFirstIsHalfway(
      database,
      owner,
      holdWorkspace,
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
      holdWorkspace,
      () => addProject(database, owner, { clientId, name: "Portal", hourlyRate }),
      () => deleteClient(database, owner, clientId),
    );

    expect(first).toMatchObject({ status: "fulfilled" });
    expect(second).toMatchObject({ status: "rejected", reason: new ClientInUse({ projects: true, invoices: false }) });
  });
});
