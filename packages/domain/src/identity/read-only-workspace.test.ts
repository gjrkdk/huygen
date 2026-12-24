import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, oauthClients, workspaces } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { hourWithTimes } from "../../test/hours";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { emailInvoice } from "../billing/email-invoice";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { finaliseInvoice } from "../billing/finalise-invoice";
import { getInvoicePdf } from "../billing/get-invoice-pdf";
import { addTimeEntry } from "../tracking/add-time-entry";
import { approveActivitySuggestion, ignoreActivitySuggestion, listActivitySuggestions, neverSuggestActivityFrom } from "../tracking/activity/activity-suggestions";
import { machineOfToken, reportAgentEvent } from "../tracking/agent/agent-events";
import { listAgentSessions } from "../tracking/agent/agent-sessions";
import { bookAgentSession } from "../tracking/agent/book-agent-session";
import { addMachine } from "../tracking/agent/machines";
import { chooseProjectFromAgentSession, neverSuggestPlaceOfAgentSession } from "../tracking/agent/session-project";
import { suggestPlaceAgain } from "../tracking/activity/activity-choices";
import { activityMoment, fakeActivitySource, repository } from "../tracking/activity/fake-activity-source";
import { ignoreCalendarSuggestion } from "../tracking/calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../tracking/calendar/fake-calendar";
import { previewTimeEntryDeletion } from "../tracking/delete-time-entry";
import { confirmImport } from "../tracking/import/confirm-import";
import { stageCsvImport, type CsvMapping } from "../tracking/import/csv/stage-csv-import";
import { undoImport } from "../tracking/import/undo-import";
import { updateWorkspaceSettings } from "./workspace-settings";
import { colleagueOf } from "../../test/members";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { deleteClient } from "../tracking/delete-client";
import { deleteProject } from "../tracking/delete-project";
import { listClients } from "../tracking/list-clients";
import { dayInMilliseconds } from "../calendar-date";
import { connectApp, listConnectedApps, revokeConnectedApp } from "./connected-apps";
import { createIdentity, type Actor } from "./identity";
import { deleteWorkspace } from "./delete-workspace";
import { fakeBillingPort } from "./fake-billing-port";
import { inviteColleague } from "./invitations";
import { leaveWorkspace, removeMember } from "./team-changes";
import { WorkspaceReadOnly } from "./read-only-workspace";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, { ...testIdentityOptions, freeAccessDays: 0 });
afterAll(() => closeDatabase(database));

const hourlyRate = { amount: 9500, currency: "EUR" as const };
const acme = { name: "Acme", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL" };

async function freeWorkspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const owner: Actor = { ...actor, billing: true };
  const clientId = (await addClient(database, owner, acme)).id;
  return { owner, clientId };
}

async function withColleague(owner: Actor) {
  return { ...(await colleagueOf(database, identity, owner, "admin")), billing: true };
}

describe("a workspace on the free plan above its limits", () => {
  it("refuses a change, naming the limit and telling the owner what to do", async () => {
    const { owner, clientId } = await freeWorkspace();
    await withColleague(owner);

    const refusal = addProject(database, owner, { clientId, name: "Portal", hourlyRate });

    await expect(refusal).rejects.toThrow(WorkspaceReadOnly);
    await expect(refusal).rejects.toMatchObject({
      excesses: [{ limit: "members", count: 2 }],
      canUpgrade: true,
      message:
        "This workspace is read only: it has 2 members, and the free plan has one, the owner. To make changes again, upgrade on the plan page in the settings, or remove members.",
    });
  });

  it("keeps reading working", async () => {
    const { owner } = await freeWorkspace();
    const admin = await withColleague(owner);

    await expect(listClients(database, admin)).resolves.toMatchObject([{ name: "Acme" }]);
  });

  it("tells an admin that the owner can make it writable again", async () => {
    const { owner, clientId } = await freeWorkspace();
    const admin = await withColleague(owner);

    await expect(addProject(database, admin, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({
      canUpgrade: false,
      message:
        "This workspace is read only: it has 2 members, and the free plan has one, the owner. The owner of the workspace can make it writable again by upgrading on the plan page in the settings or by removing members.",
    });
  });

  it("names every limit it is above", async () => {
    const { owner, clientId } = await freeWorkspace();
    for (const name of ["Globex", "Initech"]) await addClient(database, { ...owner, billing: false }, { ...acme, name });

    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({
      excesses: [{ limit: "clients", count: 3 }],
      message: "This workspace is read only: it has 3 clients, and the free plan has at most 2. To make changes again, upgrade on the plan page in the settings, or delete clients.",
    });
    await expect(addProject(database, { ...owner, role: "admin" }, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({
      message:
        "This workspace is read only: it has 3 clients, and the free plan has at most 2. The owner of the workspace can make it writable again by upgrading on the plan page in the settings or by deleting clients.",
    });
    await withColleague(owner);
    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({
      message: expect.stringMatching(/ upgrade on the plan page in the settings, or remove members and delete clients\.$/),
    });
  });

  it("lets the owner delete a project and then its client, after which changes work again", async () => {
    const { owner, clientId } = await freeWorkspace();
    const project = await addProject(database, owner, { clientId, name: "Portal", hourlyRate });
    const others = [];
    for (const name of ["Globex", "Initech"]) others.push(await addClient(database, { ...owner, billing: false }, { ...acme, name }));

    await deleteProject(database, owner, project.id);
    await expect(addClient(database, owner, acme)).rejects.toThrow();
    await deleteClient(database, owner, clientId);

    await expect(addProject(database, owner, { clientId: others[0]!.id, name: "Portal", hourlyRate })).resolves.toMatchObject({ name: "Portal" });
  });

  it("lets the owner remove members, after which changes work again", async () => {
    const { owner, clientId } = await freeWorkspace();
    const admin = await withColleague(owner);
    const other = await withColleague(owner);

    await removeMember(database, owner, admin.userId);
    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({ excesses: [{ limit: "members", count: 2 }] });
    await removeMember(database, owner, other.userId);

    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).resolves.toMatchObject({ name: "Portal" });
  });

  it("lets a member leave", async () => {
    const { owner, clientId } = await freeWorkspace();
    const admin = await withColleague(owner);
    await withColleague(owner);

    await leaveWorkspace(database, admin);

    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).rejects.toMatchObject({ excesses: [{ limit: "members", count: 2 }] });
  });

  it("lets the owner delete the workspace", async () => {
    const { owner } = await freeWorkspace();
    await withColleague(owner);

    await expect(deleteWorkspace(database, owner, { name: "Unnamed workspace" })).resolves.toBeUndefined();
  });

  it("removing the last member above the limit makes it writable", async () => {
    const { owner, clientId } = await freeWorkspace();
    const admin = await withColleague(owner);

    await removeMember(database, owner, admin.userId);

    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).resolves.toMatchObject({ name: "Portal" });
  });

  it("works again as soon as the workspace has the paid plan", async () => {
    const { owner, clientId } = await freeWorkspace();
    await withColleague(owner);
    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).rejects.toThrow(WorkspaceReadOnly);

    await inWorkspace(database, owner.workspaceId, (transaction) =>
      transaction.update(workspaces).set({ freeAccessUntil: new Date(Date.now() + dayInMilliseconds) }).where(eq(workspaces.id, owner.workspaceId)),
    );

    await expect(addProject(database, owner, { clientId, name: "Portal", hourlyRate })).resolves.toMatchObject({ name: "Portal" });
  });

  it("refuses nothing without billing", async () => {
    const { owner, clientId } = await freeWorkspace();
    await withColleague(owner);

    await expect(addProject(database, { ...owner, billing: false }, { clientId, name: "Portal", hourlyRate })).resolves.toMatchObject({ name: "Portal" });
  });
});

const ghent = {
  companyName: "Gent Studio BV",
  street: "Veldstraat 1",
  postalCode: "9000",
  city: "Gent",
  country: "BE",
  vatNumber: "BE0123456749",
  defaultVatRate: "21",
  taxName: "BTW",
  paymentTermDays: 30,
  invoiceEmailAddress: "billing@gentstudio.example",
};

async function readOnlyWorkspaceWithHistory() {
  const { owner, clientId } = await freeWorkspace();
  const beforeTheFreePlan = { ...owner, billing: false };
  await updateWorkspaceSettings(database, beforeTheFreePlan, ghent);
  const project = await addProject(database, beforeTheFreePlan, { clientId, name: "Website", hourlyRate });
  await addTimeEntry(database, beforeTheFreePlan, { projectId: project.id, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, beforeTheFreePlan, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  const invoice = await finaliseInvoice(database, beforeTheFreePlan, draft.id, async () => new TextEncoder().encode(randomUUID()), "2026-12-01");
  const staged = await stageCsvImport(database, beforeTheFreePlan, { file: csv, tool: "Timely", mapping: csvMapping });
  await confirmImport(database, beforeTheFreePlan, staged.id);
  const unbilled = await addTimeEntry(database, beforeTheFreePlan, { projectId: project.id, date: "2026-12-03", duration: "1:00" });
  await withColleague(owner);
  return { owner, entryId: unbilled.id, invoiceId: invoice.id, importId: staged.id };
}

const csv = ["Date;Client;Project;Hours", "2026-11-02;Globex;App;1,5"].join("\r\n");
const csvMapping: CsvMapping = { date: "Date", client: "Client", project: "Project", duration: "Hours" };

describe("what else a read only workspace refuses and allows", () => {
  it("refuses a preview that issues a confirmation code", async () => {
    const { owner, entryId } = await readOnlyWorkspaceWithHistory();

    await expect(previewTimeEntryDeletion(database, owner, entryId)).rejects.toThrow(WorkspaceReadOnly);
  });

  it("refuses emailing an invoice without sending the email", async () => {
    const { owner, invoiceId } = await readOnlyWorkspaceWithHistory();
    const transport = fakeEmailTransport({ sendingAddress: "invoices@huygen.example" });

    await expect(emailInvoice(database, owner, invoiceId, { recipients: ["finance@acme.example"], extraLine: null }, transport, "2026-12-02")).rejects.toThrow(
      WorkspaceReadOnly,
    );
    expect(transport.sentEmails()).toEqual([]);
  });

  it("keeps exporting working", async () => {
    const { owner, invoiceId } = await readOnlyWorkspaceWithHistory();

    await expect(getInvoicePdf(database, owner, invoiceId, async () => new Uint8Array())).resolves.toBeDefined();
  });

  it("refuses staging an import", async () => {
    const { owner } = await readOnlyWorkspaceWithHistory();

    await expect(stageCsvImport(database, owner, { file: csv, tool: "Timely", mapping: csvMapping })).rejects.toThrow(WorkspaceReadOnly);
  });

  it("lets the owner undo an import, which deletes its clients", async () => {
    const { owner, importId } = await readOnlyWorkspaceWithHistory();

    await expect(undoImport(database, owner, importId)).resolves.toMatchObject({ removed: { clients: 1 } });
  });

  it("lets everyone connect an app, to read through MCP, and revoke it", async () => {
    const { owner } = await freeWorkspace();
    await withColleague(owner);
    const clientId = randomUUID();
    await database.insert(oauthClients).values({ id: clientId, clientId, name: "Test Agent", redirectUris: ["http://127.0.0.1/callback"] });
    await connectApp(database, owner, clientId, "full");
    const [app] = await listConnectedApps(database, owner);

    await revokeConnectedApp(database, owner, app!.id);

    expect(await listConnectedApps(database, owner)).toEqual([]);
  });

  it("refuses ignoring a calendar suggestion", async () => {
    const { owner } = await freeWorkspace();
    await withColleague(owner);
    const calendar = fakeCalendar();
    const event = calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:15:00Z" });
    calendar.connect(owner.userId, [event]);

    await expect(
      ignoreCalendarSuggestion(database, owner, calendar, { date: "2026-12-18", timeZone: "Europe/Amsterdam", eventId: event.id }),
    ).rejects.toThrow(WorkspaceReadOnly);
  });

  it("refuses approving and ignoring an activity suggestion, and changing which places are suggested", async () => {
    const { owner, clientId } = await freeWorkspace();
    const project = await addProject(database, owner, { clientId, name: "Portal", hourlyRate });
    await withColleague(owner);
    const activity = fakeActivitySource();
    activity.connect(owner.userId, [activityMoment({ at: "2026-12-18T08:32:00Z" }), activityMoment({ at: "2026-12-18T08:58:00Z" })]);
    const sources = { activity, calendar: null };
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const { suggestions: [block] } = await listActivitySuggestions(database, owner, sources, day);

    await expect(approveActivitySuggestion(database, owner, sources, { ...day, id: block!.id, projectId: project.id })).rejects.toThrow(WorkspaceReadOnly);
    await expect(ignoreActivitySuggestion(database, owner, sources, { ...day, id: block!.id })).rejects.toThrow(WorkspaceReadOnly);
    await expect(neverSuggestActivityFrom(database, owner, sources, { ...day, id: block!.id, place: repository("acme/portal") })).rejects.toThrow(WorkspaceReadOnly);
    await expect(suggestPlaceAgain(database, owner, repository("acme/portal"))).rejects.toThrow(WorkspaceReadOnly);
    expect((await listActivitySuggestions(database, owner, sources, day)).suggestions).toEqual([block]);
  });

  it("refuses choosing a project from an agent session, never suggesting its place and booking it", async () => {
    const { owner, clientId } = await freeWorkspace();
    const project = await addProject(database, owner, { clientId, name: "Portal", hourlyRate });
    const { token } = await addMachine(database, owner, { name: "Laptop", typesPrompts: true });
    const at = new Date("2026-12-18T08:00:00Z");
    const place = { kind: "repository", id: "acme/portal", name: "acme/portal" } as const;
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId: "one", kind: "prompt", at, place, branch: null }, at);
    await withColleague(owner);
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const before = await listAgentSessions(database, owner, day);
    const { id } = before[0]!.sessions[0]!;

    await expect(chooseProjectFromAgentSession(database, owner, { id, place, projectId: project.id })).rejects.toThrow(WorkspaceReadOnly);
    await expect(neverSuggestPlaceOfAgentSession(database, owner, { id, place })).rejects.toThrow(WorkspaceReadOnly);
    await expect(bookAgentSession(database, owner, { ...day, id, projectId: project.id })).rejects.toThrow(WorkspaceReadOnly);
    expect(await listAgentSessions(database, owner, day)).toEqual(before);
  });

  it("refuses approving and ignoring a gap question", async () => {
    const { owner, clientId } = await freeWorkspace();
    const project = await addProject(database, owner, { clientId, name: "Portal", hourlyRate });
    await hourWithTimes(database, owner, { projectId: project.id, startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T08:30:00Z" });
    await hourWithTimes(database, owner, { projectId: project.id, startsAt: "2026-12-18T11:00:00Z", endsAt: "2026-12-18T11:30:00Z" });
    await withColleague(owner);
    const activity = fakeActivitySource();
    activity.connect(owner.userId, []);
    const sources = { activity, calendar: null };
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const { suggestions: [gap] } = await listActivitySuggestions(database, owner, sources, day);

    await expect(approveActivitySuggestion(database, owner, sources, { ...day, id: gap!.id, projectId: project.id })).rejects.toThrow(WorkspaceReadOnly);
    await expect(ignoreActivitySuggestion(database, owner, sources, { ...day, id: gap!.id })).rejects.toThrow(WorkspaceReadOnly);
    expect((await listActivitySuggestions(database, owner, sources, day)).suggestions).toEqual([gap]);
  });
});

describe("an invitation sent before the free plan", () => {
  it("cannot be accepted on the free plan, so the workspace does not go above its member limit", async () => {
    const billingIdentity = createIdentity(database, { ...testIdentityOptions, freeAccessDays: 0, billing: fakeBillingPort() });
    const { owner } = await freeWorkspace();
    const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });
    const address = `${randomUUID()}@example.com`;
    await inviteColleague(database, owner, { email: address, role: "member" }, { transport, appUrl: "https://huygen.example", billing: false });
    const token = transport.sentEmails().at(-1)!.text.match(/invitations\/([\w-]+)/)![1]!;
    const { sessionCookies } = await billingIdentity.signUp({ name: "Grace Hopper", email: address, password: "correct horse battery" });

    await expect(billingIdentity.acceptInvitation(sessionHeaders(sessionCookies), token)).rejects.toMatchObject({ limit: "members", canUpgrade: false });
    await expect(addProject(database, owner, { clientId: (await listClients(database, owner))[0]!.id, name: "Portal", hourlyRate })).resolves.toMatchObject({
      name: "Portal",
    });
  });
});

describe("the actor of a server with billing", () => {
  it("knows billing is set up, so that its changes are checked", async () => {
    const billingIdentity = createIdentity(database, { ...testIdentityOptions, billing: fakeBillingPort() });
    const { sessionCookies } = await billingIdentity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    await expect(billingIdentity.authenticate(sessionHeaders(sessionCookies))).resolves.toMatchObject({ billing: true });
    await expect(identity.authenticate(sessionHeaders(sessionCookies))).resolves.not.toHaveProperty("billing");
  });
});
