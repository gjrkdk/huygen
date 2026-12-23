import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, enterMemberUser, inArray, inWorkspace, oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens, sql, users } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { reportingMachine } from "../../test/agent-sessions";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { colleagueOf } from "../../test/members";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { creditInvoice } from "../billing/credit-invoice";
import { emailInvoice } from "../billing/email-invoice";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { fakePeppolTransport } from "../billing/fake-peppol-transport";
import { finaliseInvoice, previewInvoiceFinalisation } from "../billing/finalise-invoice";
import type { RenderInvoicePdf } from "../billing/invoice-document";
import { changeInvoiceNumbering } from "../billing/invoice-numbering";
import { markInvoiceAsPaid } from "../billing/mark-invoice-as-paid";
import { sendViaPeppol } from "../billing/send-via-peppol";
import { addClient } from "../tracking/add-client";
import { addMemberRate } from "../tracking/add-member-rate";
import { addProject } from "../tracking/add-project";
import { addProjectMemberRate } from "../tracking/add-project-member-rate";
import { addTask } from "../tracking/add-task";
import { addTaskRate } from "../tracking/add-task-rate";
import { addTimeEntry } from "../tracking/add-time-entry";
import { approveActivitySuggestion, listActivitySuggestions } from "../tracking/activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "../tracking/activity/fake-activity-source";
import { listAgentSessions } from "../tracking/agent/agent-sessions";
import { bookAgentSession } from "../tracking/agent/book-agent-session";
import { approveCalendarSuggestion } from "../tracking/calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "../tracking/calendar/fake-calendar";
import { changeProjectBillingMode } from "../tracking/change-project-billing-mode";
import { changeProjectTasks } from "../tracking/change-project-tasks";
import { confirmImport } from "../tracking/import/confirm-import";
import { stageCsvImport } from "../tracking/import/csv/stage-csv-import";
import { listClients } from "../tracking/list-clients";
import { startTimer } from "../tracking/start-timer";
import { connectApp } from "./connected-apps";
import { deleteWorkspace } from "./delete-workspace";
import { fakeBillingPort } from "./fake-billing-port";
import { keepSubscription } from "./subscription";
import { createIdentity, Forbidden, type Actor } from "./identity";
import { inviteColleague } from "./invitations";
import { connectToPeppol, getPeppolConnection } from "./peppol-connection";
import { updateWorkspaceSettings } from "./workspace-settings";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const password = "correct horse battery";

const renderedAs: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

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
};

const antwerp = { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE", vatNumber: "BE0987654321" };

const csv = ["Date;Client;Project;Task;Hours", "2026-10-02;Globex;App;Design;1,5"].join("\n");

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function workspaceOf(owner: Actor) {
  await updateWorkspaceSettings(database, owner, ghent);
  return owner;
}

async function signedUpOwner() {
  const { actor, sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password });
  return { owner: await workspaceOf(actor), headers: sessionHeaders(sessionCookies) };
}

async function grantsOfAnApp(owner: Actor, member: Actor) {
  const clientId = randomUUID();
  await database.insert(oauthClients).values({ id: clientId, clientId, name: "Test Agent", redirectUris: ["http://127.0.0.1/callback"], referenceId: owner.workspaceId });
  await connectApp(database, member, clientId, "full");
  const granted = { clientId, userId: member.userId, referenceId: owner.workspaceId, scopes: ["openid"] };
  await database.insert(oauthConsents).values({ id: randomUUID(), ...granted });
  const refreshId = randomUUID();
  await database.insert(oauthRefreshTokens).values({ id: refreshId, token: randomUUID(), ...granted });
  await database.insert(oauthAccessTokens).values({ id: randomUUID(), token: randomUUID(), refreshId, ...granted });
}

async function everythingIn(owner: Actor) {
  const admin = await colleagueOf(database, identity, owner, "admin");
  const member = await colleagueOf(database, identity, owner, "member");
  const peppol = fakePeppolTransport({ participants: [{ scheme: "0208", value: "0987654321" }] });
  await connectToPeppol(database, owner, peppol);
  peppol.verify(peppol.registeredSenders().at(-1)!.companyId);
  await getPeppolConnection(database, owner, peppol);
  await changeInvoiceNumbering(database, owner, { prefix: "INV-" });

  const staged = await stageCsvImport(database, owner, {
    file: csv,
    tool: "Timely",
    mapping: { date: "Date", client: "Client", project: "Project", task: "Task", duration: "Hours" },
  });
  await confirmImport(database, owner, staged.id);

  const { id: clientId } = await addClient(database, owner, antwerp);
  const website = await addProject(database, owner, { clientId, name: "Website", hourlyRate: euros(10000) });
  const { id: taskId } = await addTask(database, owner, { name: "Design", billable: true });
  await changeProjectTasks(database, owner, website.id, [taskId]);
  await addTaskRate(database, owner, website.id, taskId, { hourlyRate: euros(12000) });
  await addMemberRate(database, owner, member.userId, { hourlyRate: euros(8000) });
  const hosting = await addProject(database, owner, { clientId, name: "Hosting", hourlyRate: euros(5000) });
  await changeProjectBillingMode(database, owner, hosting.id, { billingMode: "person" });
  await addProjectMemberRate(database, owner, hosting.id, member.userId, { hourlyRate: euros(9000) });

  await addTimeEntry(database, member, { projectId: website.id, taskId, date: "2026-11-03", duration: "2:00" });
  const draft = await createDraftInvoice(database, owner, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  const invoice = await finaliseInvoice(database, owner, draft.id, renderedAs, "2026-12-01");
  await emailInvoice(database, owner, invoice.id, { recipients: ["billing@antwerpen.example"] }, fakeEmailTransport(), "2026-12-02");
  await sendViaPeppol(database, owner, invoice.id, peppol);
  await markInvoiceAsPaid(database, owner, invoice.id, { paidOn: "2026-12-05" }, "2026-12-05");
  await creditInvoice(database, owner, invoice.id, renderedAs, "2026-12-10");

  await addTimeEntry(database, member, { projectId: website.id, date: "2026-12-03", duration: "1:00" });
  const next = await createDraftInvoice(database, owner, { clientId, from: "2026-12-01", to: "2026-12-31" }, "2026-12-15");
  await previewInvoiceFinalisation(database, owner, next.id, "2026-12-15");

  const calendar = fakeCalendar();
  const weekly = calendarEvent({ seriesId: "weekly", title: "Weekly", startsAt: "2026-12-14T09:00:00Z", endsAt: "2026-12-14T10:00:00Z" });
  calendar.connect(member.userId, [weekly]);
  await approveCalendarSuggestion(database, member, calendar, { date: "2026-12-14", timeZone: "Europe/Amsterdam", eventId: weekly.id, projectId: website.id, taskId });

  const activity = fakeActivitySource();
  activity.connect(member.userId, [activityMoment({ at: "2026-12-14T13:00:00Z" }), activityMoment({ at: "2026-12-14T13:20:00Z" })]);
  const activityDay = { date: "2026-12-14", timeZone: "Europe/Amsterdam" };
  const { suggestions: [block] } = await listActivitySuggestions(database, member, { activity, calendar }, activityDay);
  await approveActivitySuggestion(database, member, { activity, calendar }, { ...activityDay, id: block!.id, projectId: website.id });

  const { report } = await reportingMachine(database, member);
  await report("prompt", "2026-12-15T09:00:00");
  await report("stop", "2026-12-15T09:30:00");
  const sessionDay = { date: "2026-12-15", timeZone: "Europe/Amsterdam" };
  const [agentDay] = await listAgentSessions(database, member, sessionDay);
  await bookAgentSession(database, member, { ...sessionDay, id: agentDay!.sessions[0]!.id, projectId: website.id });

  await startTimer(database, member, { projectId: website.id, date: "2026-12-16" });
  await inviteColleague(database, owner, { email: `${randomUUID()}@example.com`, role: "member" }, { transport: fakeEmailTransport(), appUrl: "https://huygen.example" });
  await grantsOfAnApp(owner, member);
  const billing = fakeBillingPort();
  const subscriptionId = `sub_${randomUUID()}`;
  billing.keep({
    id: subscriptionId,
    customerId: "cus_Gent",
    workspaceId: owner.workspaceId,
    status: "canceled",
    interval: "month",
    quantity: 3,
    currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    cancelAt: null,
    pricePerMember: { amount: 900, currency: "EUR" },
  });
  await keepSubscription(database, billing, { eventId: `evt_${randomUUID()}`, subscriptionId, workspaceId: owner.workspaceId });
  return { admin, member };
}

type WorkspaceReference = {
  table: string;
  column: string;
};

async function workspaceReferences(): Promise<WorkspaceReference[]> {
  const columns = await database.execute<WorkspaceReference>(sql`
    select referencing.relname as "table", attribute.attname as "column"
    from pg_constraint foreign_key
    join pg_class referencing on referencing.oid = foreign_key.conrelid
    join pg_attribute attribute on attribute.attrelid = foreign_key.conrelid and attribute.attnum = any (foreign_key.conkey)
    where foreign_key.contype = 'f' and foreign_key.confrelid = 'public.workspaces'::regclass
    union
    select table_name, column_name from information_schema.columns
    where table_schema = 'public'
      and (column_name in ('workspace_id', 'current_workspace_id', 'reference_id') or (table_name = 'workspaces' and column_name = 'id'))
    order by 1, 2`);
  return [...columns];
}

function rowsReferring(workspaceId: string, seenBy?: string) {
  return inWorkspace(database, workspaceId, async (transaction) => {
    if (seenBy) await enterMemberUser(transaction, seenBy);
    const counted: Record<string, number> = {};
    for (const { table, column } of await workspaceReferences()) {
      const [row] = await transaction.execute<{ count: number }>(
        sql`select count(*)::int as count from ${sql.identifier(table)} where ${sql.identifier(column)}::text = ${workspaceId}`,
      );
      counted[`${table}.${column}`] = row!.count;
    }
    return counted;
  });
}

const referencesWithRows = (counted: Record<string, number>) => Object.keys(counted).filter((reference) => counted[reference]! > 0);

describe("deleteWorkspace", () => {
  let owner: Actor;
  let admin: Actor;
  let member: Actor;
  let before: Record<string, number>;
  let other: Actor;

  beforeAll(async () => {
    ({ owner } = await signedUpOwner());
    ({ admin, member } = await everythingIn(owner));
    ({ owner: other } = await signedUpOwner());
    await addClient(database, other, antwerp);
    before = await rowsReferring(owner.workspaceId, member.userId);
  }, 60_000);

  it("starts from a workspace with rows in every table that refers to a workspace", () => {
    expect(Object.keys(before).length).toBeGreaterThan(25);
    expect(Object.keys(before).filter((reference) => before[reference] === 0)).toEqual([]);
  });

  it("refuses an admin and a member", async () => {
    await expect(deleteWorkspace(database, admin, { name: ghent.companyName })).rejects.toThrow(Forbidden);
    await expect(deleteWorkspace(database, member, { name: ghent.companyName })).rejects.toThrow(Forbidden);
    expect(await rowsReferring(owner.workspaceId, member.userId)).toEqual(before);
  });

  it("refuses a name that is not the workspace's", async () => {
    expect(await invalidFieldsOf(deleteWorkspace(database, owner, { name: "Gent Studio" }))).toEqual({
      name: "Type the name of the workspace, Gent Studio BV, to delete it.",
    });
    expect(await rowsReferring(owner.workspaceId, member.userId)).toEqual(before);
  });

  it("deletes every row that refers to the workspace and keeps its members' accounts and other workspaces", async () => {
    await deleteWorkspace(database, owner, { name: " Gent Studio BV " });

    expect(referencesWithRows(await rowsReferring(owner.workspaceId, member.userId))).toEqual([]);
    const accounts = await database.select({ id: users.id }).from(users).where(inArray(users.id, [owner.userId, admin.userId, member.userId]));
    expect(accounts).toHaveLength(3);
    expect(await listClients(database, other)).toHaveLength(1);
  });
});

describe("deleteWorkspace of a workspace without a name", () => {
  it("asks for the name it is shown under", async () => {
    const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password });

    expect(await invalidFieldsOf(deleteWorkspace(database, actor, { name: "" }))).toEqual({
      name: "Type the name of the workspace, Unnamed workspace, to delete it.",
    });
    await deleteWorkspace(database, actor, { name: "Unnamed workspace" });

    expect(referencesWithRows(await rowsReferring(actor.workspaceId))).toEqual([]);
  });
});
