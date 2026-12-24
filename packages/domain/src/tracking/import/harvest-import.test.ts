import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, inWorkspace, sql } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { createIdentity, type Actor } from "../../identity/identity";
import { updateWorkspaceSettings } from "../../identity/workspace-settings";
import { addClient } from "../add-client";
import { addProject } from "../add-project";
import { addTask } from "../add-task";
import { deleteClient } from "../delete-client";
import { deleteProject } from "../delete-project";
import { deleteTask } from "../delete-task";
import { listTimeEntries } from "../list-time-entries";
import { listTasks } from "../list-tasks";
import { listAuditRecords } from "../../audit/list-audit-records";
import { stageHarvestImport } from "./stage-harvest-import";
import { getImportPreview } from "./get-import-preview";
import { confirmImport } from "./confirm-import";
import { changeImport } from "./change-import";
import { undoImport } from "./undo-import";
import { listImports } from "./list-imports";
import { ImportNotFound, ImportNotUndoable, HarvestCredentialsRefused, WorkspaceCountryMissing } from "./import-errors";
import { creditInvoice } from "../../billing/credit-invoice";
import type { RenderInvoicePdf } from "../../billing/invoice-document";
import type { FetchHarvest, ImportData } from "./import-data";
import { changeTimeEntry } from "../change-time-entry";
import { deleteTimeEntry } from "../delete-time-entry";
import { listUnbilledTime } from "../time-overview";
import { createDraftInvoice } from "../../billing/create-draft-invoice";
import { NothingToInvoice } from "../../billing/invoice-errors";
import { TimeEntryOnInvoice } from "../time-entry-on-invoice";
import { changeClient } from "../change-client";
import { previewClientCurrencyChange } from "../client-currency";
import { addProjectRate } from "../add-project-rate";
import { addTaskRate } from "../add-task-rate";
import { addProjectMemberRate } from "../add-project-member-rate";
import { changeProjectBillingMode } from "../change-project-billing-mode";
import { resumeTimer } from "../resume-timer";
import { addTimeEntry } from "../add-time-entry";
import { finaliseInvoice } from "../../billing/finalise-invoice";
import { changeInvoiceNumbering, getInvoiceNumbering } from "../../billing/invoice-numbering";
import { clientsWithDetails, projectsWithRates } from "../../../test/admin-view";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());
const credentials = { token: "a-secret-harvest-token", accountId: "123456" };
const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

function harvestAccount(): ImportData {
  return {
    clients: [
      { sourceId: "101", name: "Acme", currency: "EUR" },
      { sourceId: "102", name: "Globex", currency: "USD" },
    ],
    projects: [
      { sourceId: "201", clientSourceId: "101", name: "Website", hourlyRate: { amount: 9500, currency: "EUR" } },
      { sourceId: "202", clientSourceId: "102", name: "App", hourlyRate: { amount: 12000, currency: "USD" } },
    ],
    tasks: [
      { sourceId: "301", name: "Design", billable: true },
      { sourceId: "302", name: "Admin", billable: false },
    ],
    timeEntries: [
      { sourceId: "401", projectSourceId: "201", taskSourceId: "301", date: "2026-11-02", minutes: 127, note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" } },
      { sourceId: "402", projectSourceId: "201", taskSourceId: "302", date: "2026-11-03", minutes: 30, note: null, hourlyRate: { amount: 0, currency: "EUR" } },
      { sourceId: "403", projectSourceId: "202", taskSourceId: "301", date: "2026-11-04", minutes: 90, note: "Screens", hourlyRate: { amount: 11000, currency: "USD" } },
    ],
  };
}

function fakeHarvest(data: ImportData = harvestAccount()) {
  const calls: { token: string; accountId: string }[] = [];
  const fetchHarvest: FetchHarvest = async (given) => {
    calls.push(given);
    return data;
  };
  return { fetchHarvest, calls };
}

let actor: Actor;

beforeEach(async () => {
  ({ actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }));
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
});

async function deleteProjectWithItsTime(name: string) {
  const project = (await projectsWithRates(database, actor)).find((candidate) => candidate.name === name)!;
  const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries).filter((entry) => entry.project.id === project.id);
  for (const { id } of entries) await deleteTimeEntry(database, actor, id);
  await deleteProject(database, actor, project.id);
  return project;
}

describe("stageHarvestImport", () => {
  it("fetches the account once with the token and shows what the import would create", async () => {
    const harvest = fakeHarvest();

    const preview = await stageHarvestImport(database, actor, credentials, harvest.fetchHarvest);

    expect(harvest.calls).toEqual([credentials]);
    expect(preview).toEqual({
      id: expect.any(String),
      source: "harvest",
      tool: "Harvest",
      stagedAt: expect.any(Date),
      expiresAt: new Date(preview.stagedAt.getTime() + 24 * 60 * 60 * 1000),
      counts: {
        clients: { new: 2, matched: 0, importedBefore: 0 },
        projects: { new: 2, matched: 0, importedBefore: 0 },
        tasks: { new: 2, matched: 0, importedBefore: 0 },
        timeEntries: { new: 3, importedBefore: 0 },
      },
      clients: [
        { name: "Acme", outcome: "new" },
        { name: "Globex", outcome: "new" },
      ],
      projects: [
        { name: "Website", clientName: "Acme", outcome: "new" },
        { name: "App", clientName: "Globex", outcome: "new" },
      ],
      tasks: [
        { name: "Design", outcome: "new" },
        { name: "Admin", outcome: "new" },
      ],
      people: [],
      person: null,
      billingSettingsHidden: false,
      dateOrder: null,
      projectRates: [],
      warnings: [],
      invoiceNumbering: null,
    });
    expect(await clientsWithDetails(database, actor)).toEqual([]);
  });

  it("matches clients, projects within their client and tasks by name, ignoring case and surrounding spaces", async () => {
    const acme = await addClient(database, actor, { name: "  ACME ", ...address });
    await addProject(database, actor, { clientId: acme.id, name: "website", hourlyRate: { amount: 5000, currency: "EUR" } });
    await addTask(database, actor, { name: "design ", billable: true });
    const globex = await addClient(database, actor, { name: "Globex", ...address });
    await addProject(database, actor, { clientId: globex.id, name: "Website", hourlyRate: { amount: 5000, currency: "EUR" } });

    const preview = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    expect(preview.clients).toEqual([
      { name: "Acme", outcome: "matched" },
      { name: "Globex", outcome: "matched" },
    ]);
    expect(preview.projects).toEqual([
      { name: "Website", clientName: "Acme", outcome: "matched" },
      { name: "App", clientName: "Globex", outcome: "new" },
    ]);
    expect(preview.tasks).toEqual([
      { name: "Design", outcome: "matched" },
      { name: "Admin", outcome: "new" },
    ]);
  });

  it("refuses without a token or an account id, before asking Harvest", async () => {
    const harvest = fakeHarvest();

    expect(await invalidFieldsOf(stageHarvestImport(database, actor, { token: " ", accountId: "" }, harvest.fetchHarvest))).toEqual({
      token: "Enter a Harvest personal access token.",
      accountId: "Enter your Harvest account id.",
    });
    expect(harvest.calls).toEqual([]);
  });

  it("reports a token or account id that Harvest refuses on the token", async () => {
    const refusing: FetchHarvest = async () => {
      throw new HarvestCredentialsRefused();
    };

    expect(await invalidFieldsOf(stageHarvestImport(database, actor, credentials, refusing))).toEqual({
      token: "Harvest did not accept this token and account id.",
    });
  });

  it("refuses while the workspace has no country, which imported clients get", async () => {
    const other = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;

    await expect(stageHarvestImport(database, other, credentials, fakeHarvest().fetchHarvest)).rejects.toBeInstanceOf(
      WorkspaceCountryMissing,
    );
  });
});

describe("getImportPreview", () => {
  it("shows the staged import again from what was fetched, without asking Harvest", async () => {
    const harvest = fakeHarvest();
    const staged = await stageHarvestImport(database, actor, credentials, harvest.fetchHarvest);

    expect(await getImportPreview(database, actor, staged.id)).toEqual(staged);
    expect(harvest.calls).toHaveLength(1);
  });

  it("never keeps the token", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    expect(JSON.stringify(await getImportPreview(database, actor, staged.id))).not.toContain(credentials.token);
    const rows = await inWorkspace(database, actor.workspaceId, (transaction) =>
      transaction.execute(sql`select * from imports where id = ${staged.id}`),
    );
    expect(JSON.stringify(rows)).not.toContain(credentials.token);
  });

  it("discards a staged import after 24 hours", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await inWorkspace(database, actor.workspaceId, (transaction) =>
      transaction.execute(sql`update imports set staged_at = now() - interval '24 hours 1 second' where id = ${staged.id}`),
    );

    await expect(getImportPreview(database, actor, staged.id)).rejects.toBeInstanceOf(ImportNotFound);
    await expect(confirmImport(database, actor, staged.id)).rejects.toBeInstanceOf(ImportNotFound);
  });

  it("does not show another user's staged import", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    const other = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;

    await expect(getImportPreview(database, other, staged.id)).rejects.toBeInstanceOf(ImportNotFound);
    await expect(getImportPreview(database, actor, "not-a-uuid")).rejects.toBeInstanceOf(ImportNotFound);
  });
});

describe("confirmImport", () => {
  it("writes clients, projects, tasks and time from the staged data", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    const result = await confirmImport(database, actor, staged.id);

    expect(result).toEqual({
      id: staged.id,
      source: "harvest",
      counts: {
        clients: { new: 2, matched: 0, importedBefore: 0 },
        projects: { new: 2, matched: 0, importedBefore: 0 },
        tasks: { new: 2, matched: 0, importedBefore: 0 },
        timeEntries: { new: 3, importedBefore: 0 },
      },
    });
    const clients = await clientsWithDetails(database, actor);
    expect(clients.map(({ name, currency, country }) => ({ name, currency, country }))).toEqual([
      { name: "Acme", currency: "EUR", country: "NL" },
      { name: "Globex", currency: "USD", country: "NL" },
    ]);
    const projects = await projectsWithRates(database, actor);
    expect(projects.map(({ name, client, rates, tasks }) => ({ name, client: client.name, rates, tasks: tasks.map((task) => task.name) }))).toEqual([
      { name: "App", client: "Globex", rates: [{ hourlyRate: { amount: 12000, currency: "USD" }, startsOn: "2026-11-04" }], tasks: ["Design"] },
      {
        name: "Website",
        client: "Acme",
        rates: [{ hourlyRate: { amount: 9500, currency: "EUR" }, startsOn: "2026-11-02" }],
        tasks: ["Admin", "Design"],
      },
    ]);
    expect((await listTasks(database, actor)).map(({ name, billable }) => ({ name, billable }))).toEqual([
      { name: "Admin", billable: false },
      { name: "Design", billable: true },
    ]);
    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(
      entries.map(({ date, durationMinutes, note, hourlyRate, project, task, source, sourceApp }) => ({
        date,
        durationMinutes,
        note,
        hourlyRate,
        project: project.name,
        task: task?.name,
        source,
        sourceApp,
      })),
    ).toEqual([
      { date: "2026-11-04", durationMinutes: 90, note: "Screens", hourlyRate: { amount: 11000, currency: "USD" }, project: "App", task: "Design", source: "import", sourceApp: "Harvest" },
      { date: "2026-11-03", durationMinutes: 30, note: null, hourlyRate: { amount: 0, currency: "EUR" }, project: "Website", task: "Admin", source: "import", sourceApp: "Harvest" },
      { date: "2026-11-02", durationMinutes: 127, note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" }, project: "Website", task: "Design", source: "import", sourceApp: "Harvest" },
    ]);
  });

  it("brings time invoiced in Harvest over invoiced there, with its invoice number", async () => {
    const data = harvestAccount();
    data.timeEntries[0] = { ...data.timeEntries[0]!, invoiced: { number: "1001" } };
    data.timeEntries[2] = { ...data.timeEntries[2]!, invoiced: { number: null } };
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(data).fetchHarvest)).id);

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);

    expect(entries.map(({ note, onInvoice, invoicedElsewhere }) => ({ note, onInvoice, invoicedElsewhere }))).toEqual([
      { note: "Screens", onInvoice: true, invoicedElsewhere: { tool: "Harvest", number: null } },
      { note: null, onInvoice: false, invoicedElsewhere: null },
      { note: "Homepage", onInvoice: true, invoicedElsewhere: { tool: "Harvest", number: "1001" } },
    ]);
  });

  it("locks time invoiced in Harvest: it cannot be changed or deleted, is not unbilled and no draft takes it", async () => {
    const data = harvestAccount();
    data.timeEntries[0] = { ...data.timeEntries[0]!, invoiced: { number: "1001" } };
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(data).fetchHarvest)).id);
    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    const invoiced = entries.find((entry) => entry.note === "Homepage")!;

    const refused = "This time entry was invoiced in Harvest #1001 and can no longer be changed or deleted.";
    await expect(changeTimeEntry(database, actor, invoiced.id, { projectId: invoiced.project.id, date: "2026-11-02", duration: "1:00" })).rejects.toThrow(
      refused,
    );
    await expect(deleteTimeEntry(database, actor, invoiced.id)).rejects.toThrow(refused);
    await expect(deleteTimeEntry(database, actor, invoiced.id)).rejects.toBeInstanceOf(TimeEntryOnInvoice);
    await expect(resumeTimer(database, actor, invoiced.id, { today: invoiced.date })).rejects.toThrow(refused);
    expect((await listUnbilledTime(database, actor)).entries.map(({ note }) => note)).toEqual(["Screens"]);
    const acme = (await clientsWithDetails(database, actor)).find((client) => client.name === "Acme")!;
    await expect(createDraftInvoice(database, actor, { clientId: acme.id, from: "2026-11-01", to: "2026-11-30" })).rejects.toThrow(NothingToInvoice);
  });

  it("keeps the rate of time invoiced in Harvest when a project or task rate covering its date is added", async () => {
    const data = harvestAccount();
    const homepage = data.timeEntries[0]!;
    data.timeEntries[0] = { ...homepage, invoiced: { number: "1001" } };
    data.timeEntries.push({ ...homepage, sourceId: "404", date: "2026-11-04", note: "Footer" });
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(data).fetchHarvest)).id);
    const website = (await projectsWithRates(database, actor)).find((project) => project.name === "Website")!;
    const design = (await listTasks(database, actor)).find((task) => task.name === "Design")!;

    const ratesOnWebsite = async () =>
      (await listTimeEntries(database, actor))
        .flatMap((day) => day.entries)
        .filter(({ project, note }) => project.name === "Website" && note !== null)
        .map(({ note, hourlyRate }) => ({ note, hourlyRate }));

    await addProjectRate(database, actor, website.id, { hourlyRate: { amount: 12000, currency: "EUR" }, startsOn: "2026-11-02" });
    expect(await ratesOnWebsite()).toEqual([
      { note: "Footer", hourlyRate: { amount: 12000, currency: "EUR" } },
      { note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" } },
    ]);

    await addTaskRate(database, actor, website.id, design.id, { hourlyRate: { amount: 15000, currency: "EUR" }, startsOn: "2026-11-02" });
    expect(await ratesOnWebsite()).toEqual([
      { note: "Footer", hourlyRate: { amount: 15000, currency: "EUR" } },
      { note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" } },
    ]);
  });

  it("keeps the rate of time invoiced in Harvest when its client changes currency", async () => {
    const data = harvestAccount();
    data.timeEntries[0] = { ...data.timeEntries[0]!, invoiced: { number: "1001" } };
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(data).fetchHarvest)).id);
    const acme = (await clientsWithDetails(database, actor)).find((client) => client.name === "Acme")!;

    expect((await previewClientCurrencyChange(database, actor, acme.id)).unbilledTimeEntries).toBe(1);
    await changeClient(database, actor, acme.id, { name: "Acme", ...address, currency: "USD" });

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.filter(({ project }) => project.name === "Website").map(({ note, hourlyRate }) => ({ note, hourlyRate }))).toEqual([
      { note: null, hourlyRate: { amount: 0, currency: "USD" } },
      { note: "Homepage", hourlyRate: { amount: 9500, currency: "EUR" } },
    ]);
  });

  it("never changes a matched record and adds the imported time to it", async () => {
    const acme = await addClient(database, actor, { name: "acme", ...address, currency: "EUR" });
    const website = await addProject(database, actor, {
      clientId: acme.id,
      name: "WEBSITE",
      hourlyRate: { amount: 5000, currency: "EUR" },
      startsOn: "2026-01-01",
    });
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    await confirmImport(database, actor, staged.id);

    const clients = await clientsWithDetails(database, actor);
    expect(clients.filter((client) => client.id === acme.id)).toEqual([expect.objectContaining({ name: "acme", street: "Keizersgracht 1" })]);
    const [project] = (await projectsWithRates(database, actor)).filter((each) => each.id === website.id);
    expect(project).toEqual(expect.objectContaining({ name: "WEBSITE", rates: website.rates, tasks: [] }));
    const onWebsite = (await listTimeEntries(database, actor)).flatMap((day) => day.entries).filter((entry) => entry.project.id === website.id);
    expect(onWebsite.map((entry) => [entry.date, entry.hourlyRate])).toEqual([
      ["2026-11-03", { amount: 0, currency: "EUR" }],
      ["2026-11-02", { amount: 9500, currency: "EUR" }],
    ]);
  });

  it("keeps the number of a rate in the currency of a matched client, as a currency change does", async () => {
    await addClient(database, actor, { name: "Globex", ...address, currency: "JPY" });
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    await confirmImport(database, actor, staged.id);

    const [app] = (await projectsWithRates(database, actor)).filter((project) => project.name === "App");
    expect(app!.rates).toEqual([{ hourlyRate: { amount: 120, currency: "JPY" }, startsOn: "2026-11-04" }]);
    const onApp = (await listTimeEntries(database, actor)).flatMap((day) => day.entries).filter((entry) => entry.project.id === app!.id);
    expect(onApp.map((entry) => entry.hourlyRate)).toEqual([{ amount: 110, currency: "JPY" }]);
  });

  it("refuses to confirm when the workspace lost its country after staging", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await updateWorkspaceSettings(database, actor, { companyName: "Studio", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });

    await expect(confirmImport(database, actor, staged.id)).rejects.toBeInstanceOf(WorkspaceCountryMissing);
  });

  it("creates nothing twice when the same account is imported again", async () => {
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest)).id);
    const account = harvestAccount();
    account.timeEntries.push({ sourceId: "404", projectSourceId: "201", taskSourceId: null, date: "2026-11-05", minutes: 15, note: null, hourlyRate: { amount: 9500, currency: "EUR" } });

    const again = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(again.counts).toEqual({
      clients: { new: 0, matched: 0, importedBefore: 2 },
      projects: { new: 0, matched: 0, importedBefore: 2 },
      tasks: { new: 0, matched: 0, importedBefore: 2 },
      timeEntries: { new: 1, importedBefore: 3 },
    });
    expect(again.clients).toEqual([
      { name: "Acme", outcome: "imported_before" },
      { name: "Globex", outcome: "imported_before" },
    ]);
    await confirmImport(database, actor, again.id);
    expect(await clientsWithDetails(database, actor)).toHaveLength(2);
    expect(await projectsWithRates(database, actor)).toHaveLength(2);
    expect(await listTasks(database, actor)).toHaveLength(2);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(4);
  });

  it("writes everything once when staged imports of the same account are confirmed at the same time", async () => {
    const staged = [];
    for (let tab = 0; tab < 5; tab++) staged.push(await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest));

    const results = await Promise.all(staged.map(({ id }) => confirmImport(database, actor, id)));

    expect(results.map(({ counts }) => counts.timeEntries.new).toSorted()).toEqual([0, 0, 0, 0, 3]);
    expect(await clientsWithDetails(database, actor)).toHaveLength(2);
    expect(await projectsWithRates(database, actor)).toHaveLength(2);
    expect(await listTasks(database, actor)).toHaveLength(2);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
  });

  it("leaves out a project whose client was not fetched, with its time", async () => {
    const account = harvestAccount();
    account.projects.push({ sourceId: "203", clientSourceId: "199", name: "Orphan", hourlyRate: null });
    account.timeEntries.push({ sourceId: "404", projectSourceId: "203", taskSourceId: "301", date: "2026-11-05", minutes: 60, note: null, hourlyRate: { amount: 0, currency: "EUR" } });
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.projects.map(({ name }) => name)).toEqual(["Website", "App"]);
    expect(staged.counts.timeEntries).toEqual({ new: 3, importedBefore: 0 });
    await confirmImport(database, actor, staged.id);
    expect((await projectsWithRates(database, actor)).map(({ name }) => name)).toEqual(["App", "Website"]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
  });

  it("leaves out time on a project that was not fetched", async () => {
    const account = harvestAccount();
    account.timeEntries.push({ sourceId: "404", projectSourceId: "299", taskSourceId: "301", date: "2026-11-05", minutes: 60, note: null, hourlyRate: { amount: 0, currency: "EUR" } });
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.counts.timeEntries).toEqual({ new: 3, importedBefore: 0 });
    await confirmImport(database, actor, staged.id);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries).map(({ date }) => date)).not.toContain("2026-11-05");
  });

  it("imports time whose task was not fetched without a task", async () => {
    const account = harvestAccount();
    account.timeEntries = [{ sourceId: "404", projectSourceId: "201", taskSourceId: "399", date: "2026-11-05", minutes: 60, note: null, hourlyRate: { amount: 9500, currency: "EUR" } }];
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    await confirmImport(database, actor, staged.id);

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.map(({ date, task }) => ({ date, task }))).toEqual([{ date: "2026-11-05", task: null }]);
    const [website] = (await projectsWithRates(database, actor)).filter(({ name }) => name === "Website");
    expect(website!.tasks).toEqual([]);
  });

  it("starts the rate of a new project without imported time today", async () => {
    const account = harvestAccount();
    account.timeEntries = account.timeEntries.filter(({ projectSourceId }) => projectSourceId !== "202");
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    await confirmImport(database, actor, staged.id);

    const [app] = (await projectsWithRates(database, actor)).filter(({ name }) => name === "App");
    expect(app!.rates).toEqual([{ hourlyRate: { amount: 12000, currency: "USD" }, startsOn: new Date().toISOString().slice(0, 10) }]);
  });

  it("skips a task it imported before after the user deleted it", async () => {
    const account = harvestAccount();
    account.tasks.push({ sourceId: "303", name: "Research", billable: true });
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest)).id);
    const [research] = (await listTasks(database, actor)).filter(({ name }) => name === "Research");
    await deleteTask(database, actor, research!.id);

    const again = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(again.tasks).toContainEqual({ name: "Research", outcome: "imported_before" });
    expect(again.counts.tasks).toEqual({ new: 0, matched: 0, importedBefore: 3 });
    await confirmImport(database, actor, again.id);
    expect((await listTasks(database, actor)).map(({ name }) => name)).toEqual(["Admin", "Design"]);
  });

  it("imports new time on a deleted imported task without its task", async () => {
    const account = harvestAccount();
    account.tasks.push({ sourceId: "303", name: "Research", billable: true });
    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest)).id);
    const [research] = (await listTasks(database, actor)).filter(({ name }) => name === "Research");
    await deleteTask(database, actor, research!.id);
    account.timeEntries.push({ sourceId: "404", projectSourceId: "201", taskSourceId: "303", date: "2026-11-05", minutes: 45, note: null, hourlyRate: { amount: 9500, currency: "EUR" } });

    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest)).id);

    const entries = (await listTimeEntries(database, actor)).flatMap((day) => day.entries);
    expect(entries.filter(({ date }) => date === "2026-11-05").map(({ task }) => task)).toEqual([null]);
  });

  it("makes an imported project and its client again after the user deleted them, with only the new time", async () => {
    const first = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, first.id);
    await deleteProjectWithItsTime("Website");
    await deleteClient(database, actor, (await clientsWithDetails(database, actor)).find(({ name }) => name === "Acme")!.id);
    const account = harvestAccount();
    const newHour = { ...account.timeEntries[0]!, sourceId: "404", date: "2026-11-09", note: "Contact page" };

    const again = await stageHarvestImport(database, actor, credentials, fakeHarvest({ ...account, timeEntries: [...account.timeEntries, newHour] }).fetchHarvest);
    const { counts } = await confirmImport(database, actor, again.id);

    expect(counts).toEqual({
      clients: { new: 1, matched: 0, importedBefore: 1 },
      projects: { new: 1, matched: 0, importedBefore: 1 },
      tasks: { new: 0, matched: 0, importedBefore: 2 },
      timeEntries: { new: 1, importedBefore: 3 },
    });
    expect((await projectsWithRates(database, actor)).map(({ name, client }) => [name, client.name])).toEqual([["App", "Globex"], ["Website", "Acme"]]);
    const notes = (await listTimeEntries(database, actor)).flatMap(({ entries }) => entries.map(({ note }) => note));
    expect(notes).toEqual(["Contact page", "Screens"]);
  });

  it("matches a project by name after the user deleted the imported one and added it again", async () => {
    const first = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, first.id);
    const { client } = await deleteProjectWithItsTime("Website");
    await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 5000, currency: "EUR" } });

    const again = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    expect(again.projects).toEqual([
      { name: "Website", clientName: "Acme", outcome: "matched" },
      { name: "App", clientName: "Globex", outcome: "imported_before" },
    ]);
  });

  it("confirms a staged import only once", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);

    await expect(confirmImport(database, actor, staged.id)).rejects.toBeInstanceOf(ImportNotFound);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
  });

  it("writes one audit record with the source and the counts", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);

    expect(await listAuditRecords(database, actor, staged.id)).toEqual([
      expect.objectContaining({
        action: "import.confirmed",
        actorUserId: actor.userId,
        before: null,
        after: {
          source: "harvest",
          tool: "Harvest",
          counts: {
            clients: { new: 2, matched: 0, importedBefore: 0 },
            projects: { new: 2, matched: 0, importedBefore: 0 },
            tasks: { new: 2, matched: 0, importedBefore: 0 },
            timeEntries: { new: 3, importedBefore: 0 },
          },
        },
      }),
    ]);
  });
});

describe("invoice numbering after Harvest", () => {
  const numberingLeftAlone = "This import suggests no invoice numbering, so the numbering is left alone. Import without setting it.";

  function accountWithInvoices(invoiceNumbers: string[]) {
    return fakeHarvest({ ...harvestAccount(), invoiceNumbers }).fetchHarvest;
  }

  async function finaliseAnInvoice() {
    const client = await addClient(database, actor, { name: "Initech", ...address });
    const project = await addProject(database, actor, { clientId: client.id, name: "Portal", hourlyRate: { amount: 10000, currency: "EUR" } });
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "1:00" });
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
    await finaliseInvoice(database, actor, draft.id, async () => new TextEncoder().encode(randomUUID()), "2026-12-10");
  }

  it("suggests continuing after the highest Harvest invoice number with its prefix", async () => {
    const preview = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0041", "INV-0042", "INV-0009"]));

    expect(preview.invoiceNumbering).toEqual({ highestNumber: "INV-0042", prefix: "INV-", nextNumber: 43 });
  });

  it("suggests the numbering by year when the Harvest numbers have no prefix Huygen can use", async () => {
    const preview = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["998", "1001", "Draft"]));

    expect(preview.invoiceNumbering).toEqual({ highestNumber: "1001", prefix: null, nextNumber: 1002 });
  });

  it("suggests nothing when Harvest has no invoice numbers", async () => {
    expect((await stageHarvestImport(database, actor, credentials, accountWithInvoices([]))).invoiceNumbering).toBeNull();
    expect((await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest)).invoiceNumbering).toBeNull();
  });

  it("suggests nothing in a workspace with a finalised invoice", async () => {
    await finaliseAnInvoice();

    expect((await stageHarvestImport(database, actor, credentials, accountWithInvoices(["1001"]))).invoiceNumbering).toBeNull();
  });

  it("suggests nothing again once an import has set the numbering", async () => {
    const first = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["1001"]));
    await confirmImport(database, actor, first.id, { invoiceNumbering: { prefix: null, nextNumber: 1002 } });

    const second = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["1001"]));

    expect(second.invoiceNumbering).toBeNull();
    expect(await invalidFieldsOf(confirmImport(database, actor, second.id, { invoiceNumbering: { prefix: "INV-", nextNumber: 5 } }))).toEqual({
      invoiceNumbering: numberingLeftAlone,
    });
  });

  it("suggests nothing once the numbering was changed in the settings", async () => {
    await changeInvoiceNumbering(database, actor, { prefix: "HUY-" });

    expect((await stageHarvestImport(database, actor, credentials, accountWithInvoices(["1001"]))).invoiceNumbering).toBeNull();
  });

  it("suggests nothing once only the next number was changed in the settings", async () => {
    await changeInvoiceNumbering(database, actor, { prefix: null, nextNumber: 500 });

    expect((await stageHarvestImport(database, actor, credentials, accountWithInvoices(["1001"]))).invoiceNumbering).toBeNull();
  });

  it("refuses a numbering when the preview suggests none, writing nothing", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, accountWithInvoices([]));

    expect(await invalidFieldsOf(confirmImport(database, actor, staged.id, { invoiceNumbering: { prefix: "INV-", nextNumber: 43 } }))).toEqual({
      invoiceNumbering: numberingLeftAlone,
    });
    expect(await clientsWithDetails(database, actor)).toEqual([]);
  });

  it("sets Huygen's numbering as confirmed with the import", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0042"]));

    await confirmImport(database, actor, staged.id, { invoiceNumbering: { prefix: "INV-", nextNumber: 43 } });

    expect(await getInvoiceNumbering(database, actor, "2026-12-15")).toEqual({ prefix: "INV-", nextNumber: 43, nextInvoiceNumber: "INV-0043" });
    const actions = (await listAuditRecords(database, actor, actor.workspaceId)).map((record) => record.action);
    expect(actions).toContain("workspace.invoice_numbering_changed");
  });

  it("sets a numbering the user changed and leaves the numbering alone when they skip it", async () => {
    const changed = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0042"]));
    await confirmImport(database, actor, changed.id, { invoiceNumbering: { prefix: "HUY-", nextNumber: 100 } });
    expect(await getInvoiceNumbering(database, actor, "2026-12-15")).toMatchObject({ prefix: "HUY-", nextNumber: 100 });

    ({ actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" }));
    await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
    const skipped = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0042"]));
    await confirmImport(database, actor, skipped.id);
    expect(await getInvoiceNumbering(database, actor, "2026-12-15")).toMatchObject({ prefix: null, nextNumber: 1 });
  });

  it("refuses a numbering that Huygen's invoice numbering settings refuse, writing nothing", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0042"]));

    expect(await invalidFieldsOf(confirmImport(database, actor, staged.id, { invoiceNumbering: { prefix: "INV-1", nextNumber: 0 } }))).toEqual({
      prefix: expect.stringMatching(/^Enter a prefix/),
      nextNumber: expect.stringMatching(/^Enter a whole number/),
    });
    expect(await clientsWithDetails(database, actor)).toEqual([]);
  });

  it("refuses to set the numbering once the workspace has a finalised invoice, writing nothing", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, accountWithInvoices(["INV-0042"]));
    await finaliseAnInvoice();

    expect(await invalidFieldsOf(confirmImport(database, actor, staged.id, { invoiceNumbering: { prefix: "INV-", nextNumber: 43 } }))).toEqual({
      invoiceNumbering: numberingLeftAlone,
    });
    expect((await clientsWithDetails(database, actor)).map(({ name }) => name)).toEqual(["Initech"]);
  });
});

function entriesOf(entries: Awaited<ReturnType<typeof listTimeEntries>>) {
  return entries.flatMap((day) => day.entries).map(({ date, hourlyRate, project, task }) => ({ date, hourlyRate, project: project.name, task: task?.name }));
}

describe("rates and billability", () => {
  it("links the tasks of a new project with their rates from the start of its time", async () => {
    const account = harvestAccount();
    account.projects[0]!.tasks = [
      { taskSourceId: "301", hourlyRate: { amount: 11000, currency: "EUR" } },
      { taskSourceId: "302", hourlyRate: null },
    ];
    account.projects[1]!.tasks = [{ taskSourceId: "302", hourlyRate: null }];

    await confirmImport(database, actor, (await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest)).id);

    const projects = await projectsWithRates(database, actor);
    expect(
      projects.map(({ name, tasks, taskRates }) => ({
        name,
        tasks: tasks.map((task) => task.name),
        taskRates: taskRates.map(({ task, hourlyRate, startsOn }) => ({ task: task.name, hourlyRate, startsOn })),
      })),
    ).toEqual([
      { name: "App", tasks: ["Admin", "Design"], taskRates: [] },
      { name: "Website", tasks: ["Admin", "Design"], taskRates: [{ task: "Design", hourlyRate: { amount: 11000, currency: "EUR" }, startsOn: "2026-11-02" }] },
    ]);
  });

  it("imports the time of a fixed fee project and of a project without a rate at rate 0 and warns about them", async () => {
    const account = harvestAccount();
    account.projects[0]!.billing = "fixed_fee";
    account.projects[1]!.billing = "without_rate";
    account.projects[1]!.hourlyRate = null;
    account.projects[1]!.tasks = [{ taskSourceId: "301", hourlyRate: { amount: 15000, currency: "USD" } }];

    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.warnings).toEqual([
      { kind: "fixed_fee", projectName: "Website", clientName: "Acme" },
      { kind: "without_rate", projectName: "App", clientName: "Globex" },
    ]);
    await confirmImport(database, actor, staged.id);
    const projects = await projectsWithRates(database, actor);
    expect(projects.map(({ name, rates, taskRates }) => ({ name, rates: rates.map(({ hourlyRate }) => hourlyRate), taskRates }))).toEqual([
      { name: "App", rates: [{ amount: 0, currency: "USD" }], taskRates: [] },
      { name: "Website", rates: [{ amount: 0, currency: "EUR" }], taskRates: [] },
    ]);
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ hourlyRate }) => hourlyRate?.amount)).toEqual([0, 0, 0]);
  });

  it("matches a task only to an existing task of the same billability", async () => {
    await addTask(database, actor, { name: "Admin", billable: true });
    await addTask(database, actor, { name: "design", billable: false });
    await addTask(database, actor, { name: "Design (billable)", billable: true });

    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    expect(staged.tasks).toEqual([
      { name: "Design (billable)", outcome: "matched" },
      { name: "Admin (non-billable)", outcome: "new" },
    ]);
    await confirmImport(database, actor, staged.id);
    expect(entriesOf(await listTimeEntries(database, actor)).map(({ date, task }) => [date, task])).toEqual([
      ["2026-11-04", "Design (billable)"],
      ["2026-11-03", "Admin (non-billable)"],
      ["2026-11-02", "Design (billable)"],
    ]);
    expect((await listTasks(database, actor)).map(({ name, billable }) => [name, billable])).toContainEqual(["Admin (non-billable)", false]);
  });

  it("says when the source does not show how its projects bill", async () => {
    const account = harvestAccount();
    account.billingSettingsHidden = true;

    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.billingSettingsHidden).toBe(true);
  });

  it("warns about a skipped running timer", async () => {
    const account = harvestAccount();
    account.runningTimers = [{ projectSourceId: "202" }];

    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.warnings).toEqual([{ kind: "running_timer", projectName: "App", clientName: "Globex" }]);
  });
});

describe("changeImport with a person", () => {
  function accountOfTwo(): ImportData {
    const account = harvestAccount();
    account.people = [
      { sourceId: "7", name: "Robin" },
      { sourceId: "8", name: "Sam" },
    ];
    account.person = "7";
    account.projects[1]!.hourlyRate = null;
    account.projects[1]!.hourlyRateByPerson = { "7": { amount: 12000, currency: "USD" }, "8": { amount: 14000, currency: "USD" } };
    account.timeEntries = account.timeEntries.map((entry) => ({ ...entry, personSourceId: "7" }));
    account.timeEntries.push({ sourceId: "404", projectSourceId: "202", taskSourceId: "301", personSourceId: "8", date: "2026-11-06", minutes: 60, note: null, hourlyRate: { amount: 14000, currency: "USD" } });
    account.runningTimers = [{ projectSourceId: "201", personSourceId: "8" }];
    return account;
  }

  it("lets the user pick themself from the people in the account and imports only that person's time", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(accountOfTwo()).fetchHarvest);
    expect(staged.people).toEqual([
      { sourceId: "7", name: "Robin" },
      { sourceId: "8", name: "Sam" },
    ]);
    expect(staged.person).toBe("7");
    expect(staged.counts.timeEntries.new).toBe(3);
    expect(staged.warnings).toEqual([]);

    const chosen = await changeImport(database, actor, staged.id, { person: "8" });

    expect(chosen.person).toBe("8");
    expect(chosen.counts.timeEntries.new).toBe(1);
    expect(chosen.warnings).toEqual([{ kind: "running_timer", projectName: "Website", clientName: "Acme" }]);
    expect(await getImportPreview(database, actor, staged.id)).toEqual(chosen);
    await confirmImport(database, actor, staged.id);
    expect(entriesOf(await listTimeEntries(database, actor))).toEqual([
      { date: "2026-11-06", hourlyRate: { amount: 14000, currency: "USD" }, project: "App", task: "Design" },
    ]);
  });

  it("gives a project billed by person the rate of the chosen person", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(accountOfTwo()).fetchHarvest);
    await changeImport(database, actor, staged.id, { person: "8" });

    await confirmImport(database, actor, staged.id);

    const [app] = (await projectsWithRates(database, actor)).filter(({ name }) => name === "App");
    expect(app!.rates).toEqual([{ hourlyRate: { amount: 14000, currency: "USD" }, startsOn: "2026-11-06" }]);
  });

  it("warns about a project billed by person when the chosen person has no rate on it", async () => {
    const account = accountOfTwo();
    account.projects[1]!.hourlyRateByPerson = { "7": null };

    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(account).fetchHarvest);

    expect(staged.warnings).toEqual([{ kind: "without_rate", projectName: "App", clientName: "Globex" }]);
  });

  it("refuses a person who is not in the account", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest(accountOfTwo()).fetchHarvest);

    expect(await invalidFieldsOf(changeImport(database, actor, staged.id, { person: "9" }))).toEqual({ person: "Choose a person from the account." });
    await expect(changeImport(database, actor, randomUUID(), { person: "8" })).rejects.toBeInstanceOf(ImportNotFound);
  });
});

describe("undoImport", () => {
  it("undoes what is left of an import whose project and client the user deleted", async () => {
    const { id } = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, id);
    const { client } = await deleteProjectWithItsTime("Website");
    await deleteClient(database, actor, client.id);

    expect(await undoImport(database, actor, id)).toMatchObject({ removed: { clients: 1, projects: 1, tasks: 2, timeEntries: 1 } });

    expect(await clientsWithDetails(database, actor)).toEqual([]);
  });

  it("removes the clients, projects, tasks and time entries the import created", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);

    await undoImport(database, actor, staged.id);

    expect(await listTimeEntries(database, actor)).toEqual([]);
    expect(await projectsWithRates(database, actor)).toEqual([]);
    expect(await clientsWithDetails(database, actor)).toEqual([]);
    expect(await listTasks(database, actor)).toEqual([]);
  });

  it("removes a project it created together with the rates people were given on it", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    const [website] = (await projectsWithRates(database, actor)).filter(({ name }) => name === "Website");
    await changeProjectBillingMode(database, actor, website!.id, { billingMode: "person" });
    await addProjectMemberRate(database, actor, website!.id, actor.userId, { hourlyRate: { amount: 15000, currency: website!.hourlyRate.currency } });

    await undoImport(database, actor, staged.id);

    expect(await projectsWithRates(database, actor)).toEqual([]);
  });

  it("leaves matched clients, projects and tasks and their own time, without the imported time", async () => {
    const acme = await addClient(database, actor, { name: "Acme", ...address });
    const website = await addProject(database, actor, { clientId: acme.id, name: "Website", hourlyRate: { amount: 5000, currency: "EUR" } });
    const design = await addTask(database, actor, { name: "Design", billable: true });
    await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-10", duration: "1:00", note: "Own work" });
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);

    await undoImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ id }) => id)).toEqual([acme.id]);
    expect((await projectsWithRates(database, actor)).map(({ id }) => id)).toEqual([website.id]);
    expect((await listTasks(database, actor)).map(({ id }) => id)).toEqual([design.id]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries).map(({ note }) => note)).toEqual(["Own work"]);
  });

  it("keeps a client and project it created that now hold the user's own time, with the project's tasks", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    const [website] = (await projectsWithRates(database, actor)).filter(({ name }) => name === "Website");
    const [design] = (await listTasks(database, actor)).filter(({ name }) => name === "Design");
    await addTimeEntry(database, actor, { projectId: website!.id, taskId: design!.id, date: "2026-11-10", duration: "1:00", note: "Own work" });

    const undone = await undoImport(database, actor, staged.id);

    expect((await clientsWithDetails(database, actor)).map(({ name }) => name)).toEqual(["Acme"]);
    expect((await projectsWithRates(database, actor)).map(({ name }) => name)).toEqual(["Website"]);
    expect((await listTasks(database, actor)).map(({ name }) => name)).toEqual(["Admin", "Design"]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries).map(({ note }) => note)).toEqual(["Own work"]);
    expect(undone.removed).toEqual({ clients: 1, projects: 1, tasks: 0, timeEntries: 3 });
  });

  it("writes one audit record with the source and what it removed, and undoes an import only once", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);

    expect(await undoImport(database, actor, staged.id)).toEqual({
      id: staged.id,
      source: "harvest",
      tool: "Harvest",
      removed: { clients: 2, projects: 2, tasks: 2, timeEntries: 3 },
    });

    await expect(undoImport(database, actor, staged.id)).rejects.toBeInstanceOf(ImportNotUndoable);
    expect((await listAuditRecords(database, actor, staged.id)).map(({ action, before, after }) => ({ action, before, after }))).toEqual([
      expect.objectContaining({ action: "import.confirmed" }),
      { action: "import.undone", before: null, after: { source: "harvest", tool: "Harvest", removed: { clients: 2, projects: 2, tasks: 2, timeEntries: 3 } } },
    ]);
  });

  it("removes credited time and keeps the client, project and task the credited invoice names", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    const [acme] = (await clientsWithDetails(database, actor)).filter(({ name }) => name === "Acme");
    const draft = await createDraftInvoice(database, actor, { clientId: acme!.id, from: "2026-11-01", to: "2026-11-30" });
    await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    await creditInvoice(database, actor, draft.id, render, "2026-12-02");

    const undone = await undoImport(database, actor, staged.id);

    expect(await listTimeEntries(database, actor)).toEqual([]);
    expect((await clientsWithDetails(database, actor)).map(({ name }) => name)).toEqual(["Acme"]);
    expect((await projectsWithRates(database, actor)).map(({ name }) => name)).toEqual(["Website"]);
    expect((await listTasks(database, actor)).map(({ name }) => name)).toEqual(["Admin", "Design"]);
    expect(undone.removed).toEqual({ clients: 1, projects: 1, tasks: 0, timeEntries: 3 });
  });

  it("keeps a project and its task that a later import added time to, and that import can still be undone", async () => {
    const first = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, first.id);
    const account = harvestAccount();
    const later = await stageHarvestImport(
      database,
      actor,
      credentials,
      fakeHarvest({
        ...account,
        timeEntries: [
          ...account.timeEntries,
          { sourceId: "404", projectSourceId: "201", taskSourceId: "301", date: "2026-11-09", minutes: 60, note: "Later", hourlyRate: { amount: 9500, currency: "EUR" } },
        ],
      }).fetchHarvest,
    );
    await confirmImport(database, actor, later.id);

    const undone = await undoImport(database, actor, first.id);

    expect(undone.removed).toEqual({ clients: 1, projects: 1, tasks: 0, timeEntries: 3 });
    expect((await projectsWithRates(database, actor)).map(({ name }) => name)).toEqual(["Website"]);
    expect((await listTasks(database, actor)).map(({ name }) => name)).toEqual(["Admin", "Design"]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries).map(({ note }) => note)).toEqual(["Later"]);
    expect((await undoImport(database, actor, later.id)).removed).toEqual({ clients: 0, projects: 0, tasks: 0, timeEntries: 1 });
  });

  it("removes time invoiced in Harvest, which is on no Huygen invoice", async () => {
    const account = harvestAccount();
    const staged = await stageHarvestImport(
      database,
      actor,
      credentials,
      fakeHarvest({ ...account, timeEntries: account.timeEntries.map((entry) => ({ ...entry, invoiced: { number: "1001" } })) }).fetchHarvest,
    );
    await confirmImport(database, actor, staged.id);

    expect((await undoImport(database, actor, staged.id)).removed).toEqual({ clients: 2, projects: 2, tasks: 2, timeEntries: 3 });
    expect(await listTimeEntries(database, actor)).toEqual([]);
  });

  it("says an import that was undone already cannot be undone again", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    await undoImport(database, actor, staged.id);

    await expect(undoImport(database, actor, staged.id)).rejects.toThrow("This import was undone already or does not exist.");
    await expect(undoImport(database, actor, randomUUID())).rejects.toThrow("This import was undone already or does not exist.");
  });

  it("does not undo another user's import", async () => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    const { actor: stranger } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    await expect(undoImport(database, stranger, staged.id)).rejects.toBeInstanceOf(ImportNotUndoable);
    expect(await listImports(database, stranger)).toEqual([]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
  });

  it("lets the same import run again afterwards", async () => {
    const first = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, first.id);
    await undoImport(database, actor, first.id);

    const again = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    expect(again.counts).toEqual({
      clients: { new: 2, matched: 0, importedBefore: 0 },
      projects: { new: 2, matched: 0, importedBefore: 0 },
      tasks: { new: 2, matched: 0, importedBefore: 0 },
      timeEntries: { new: 3, importedBefore: 0 },
    });
    await confirmImport(database, actor, again.id);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
  });

  it.each([
    ["draft", async () => {}],
    ["finalised", async (invoiceId: string) => void (await finaliseInvoice(database, actor, invoiceId, render, "2026-12-01"))],
  ])("refuses while imported time is on a %s invoice, says why and removes nothing", async (_, finalise) => {
    const staged = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, staged.id);
    const [acme] = (await clientsWithDetails(database, actor)).filter(({ name }) => name === "Acme");
    const draft = await createDraftInvoice(database, actor, { clientId: acme!.id, from: "2026-11-01", to: "2026-11-30" });
    await finalise(draft.id);

    await expect(undoImport(database, actor, staged.id)).rejects.toThrow(
      "Time from this import is on an invoice, so the import cannot be undone. Take that time off the draft, or credit the invoice, first.",
    );
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toHaveLength(3);
    expect(await clientsWithDetails(database, actor)).toHaveLength(2);
  });
});

describe("listImports", () => {
  it("lists the confirmed imports, newest first, with their source, date and counts, and no longer lists an undone one", async () => {
    const first = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, first.id);
    const second = await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);
    await confirmImport(database, actor, second.id);
    await stageHarvestImport(database, actor, credentials, fakeHarvest().fetchHarvest);

    expect(await listImports(database, actor)).toEqual([
      {
        id: second.id,
        source: "harvest",
        tool: "Harvest",
        confirmedAt: expect.any(Date),
        counts: {
          clients: { new: 0, matched: 0, importedBefore: 2 },
          projects: { new: 0, matched: 0, importedBefore: 2 },
          tasks: { new: 0, matched: 0, importedBefore: 2 },
          timeEntries: { new: 0, importedBefore: 3 },
        },
      },
      {
        id: first.id,
        source: "harvest",
        tool: "Harvest",
        confirmedAt: expect.any(Date),
        counts: {
          clients: { new: 2, matched: 0, importedBefore: 0 },
          projects: { new: 2, matched: 0, importedBefore: 0 },
          tasks: { new: 2, matched: 0, importedBefore: 0 },
          timeEntries: { new: 3, importedBefore: 0 },
        },
      },
    ]);

    await undoImport(database, actor, first.id);
    expect((await listImports(database, actor)).map(({ id }) => id)).toEqual([second.id]);
  });
});
