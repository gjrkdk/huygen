import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { projectsWithRates } from "../../test/admin-view";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf } from "../../test/members";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { creditInvoice } from "../billing/credit-invoice";
import { finaliseInvoice } from "../billing/finalise-invoice";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { approveActivitySuggestion, listActivitySuggestions } from "./activity/activity-suggestions";
import { activityMoment, fakeActivitySource } from "./activity/fake-activity-source";
import { addClient } from "./add-client";
import { addProject } from "./add-project";
import { addProjectMemberRate } from "./add-project-member-rate";
import { addProjectRate } from "./add-project-rate";
import { addTask } from "./add-task";
import { addTaskRate } from "./add-task-rate";
import { addTimeEntry } from "./add-time-entry";
import { approveCalendarSuggestion, listCalendarSuggestions } from "./calendar/calendar-suggestions";
import { calendarEvent, fakeCalendar } from "./calendar/fake-calendar";
import { changeProjectBillingMode } from "./change-project-billing-mode";
import { changeProjectTasks } from "./change-project-tasks";
import { deleteProject } from "./delete-project";
import { deleteTimeEntry } from "./delete-time-entry";
import { listTasks } from "./list-tasks";
import { listTimeEntries } from "./list-time-entries";
import { ProjectInUse } from "./project-in-use";
import { ProjectNotFound } from "./project-not-found";
import { startTimer } from "./start-timer";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" as const });

const studio = { companyName: "Studio", street: "Main Street 1", postalCode: "1011 AB", city: "Amsterdam", country: "NL", vatNumber: "NL123456789B01", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 };
const render = async () => new TextEncoder().encode(randomUUID());

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  return actor;
}

let owner: Actor;
let clientId: string;
let projectId: string;

beforeEach(async () => {
  owner = await signUp();
  clientId = (await addClient(database, owner, { name: "Acme", ...address })).id;
  projectId = (await addProject(database, owner, { clientId, name: "Website", hourlyRate: euros(9500), startsOn: "2026-11-01" })).id;
});

describe("deleteProject", () => {
  it("deletes a project with its rates and its choice of tasks, keeping the tasks, and records what it was", async () => {
    const design = await addTask(database, owner, { name: "Design", billable: true });
    await changeProjectTasks(database, owner, projectId, [design.id]);
    await addProjectRate(database, owner, projectId, { hourlyRate: euros(10000), startsOn: "2026-12-01" });
    await addTaskRate(database, owner, projectId, design.id, { hourlyRate: euros(12000), startsOn: "2026-12-02" });
    await changeProjectBillingMode(database, owner, projectId, { billingMode: "person" });
    await addProjectMemberRate(database, owner, projectId, owner.userId, { hourlyRate: euros(13000), startsOn: "2026-12-03" });
    const other = await addProject(database, owner, { clientId, name: "Portal", hourlyRate: euros(8000) });
    const admin = await colleagueOf(database, identity, owner, "admin");

    await deleteProject(database, admin, projectId);

    expect(await projectsWithRates(database, owner)).toEqual([other]);
    expect(await listTasks(database, owner)).toEqual([design]);
    const deletions = (await listAuditRecords(database, owner, projectId)).filter(({ action }) => action === "project.deleted");
    expect(deletions).toEqual([
      {
        action: "project.deleted",
        actorUserId: admin.userId,
        occurredAt: expect.any(Date),
        subjectId: projectId,
        before: {
          clientId,
          name: "Website",
          billingMode: "person",
          rates: [
            { startsOn: "2026-12-01", hourlyRate: euros(10000) },
            { startsOn: "2026-11-01", hourlyRate: euros(9500) },
          ],
          taskRates: [{ taskId: design.id, startsOn: "2026-12-02", hourlyRate: euros(12000) }],
          memberRates: [{ userId: owner.userId, startsOn: "2026-12-03", hourlyRate: euros(13000) }],
          taskIds: [design.id],
        },
        after: null,
      },
    ]);
  });

  it("refuses while a time entry of anyone or a running timer is on the project", async () => {
    const reason = "This project has time entries or a running timer, so it cannot be deleted.";
    const colleague = await colleagueOf(database, identity, owner);
    const entry = await addTimeEntry(database, colleague, { projectId, date: "2026-12-04", duration: "1" });

    await expect(deleteProject(database, owner, projectId)).rejects.toThrow(new ProjectInUse({ time: true, invoices: false }));
    await expect(deleteProject(database, owner, projectId)).rejects.toThrow(reason);
    await deleteTimeEntry(database, colleague, entry.id);
    await startTimer(database, colleague, { projectId, date: "2026-12-04" });
    await expect(deleteProject(database, owner, projectId)).rejects.toThrow(reason);

    expect((await projectsWithRates(database, owner))[0]!.rates).toHaveLength(1);
  });

  it("refuses while a line of a draft or a credited invoice is on the project, also without its time", async () => {
    await updateWorkspaceSettings(database, owner, studio);
    const entry = await addTimeEntry(database, owner, { projectId, date: "2026-11-04", duration: "1" });
    const draft = await createDraftInvoice(database, owner, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
    await expect(deleteProject(database, owner, projectId)).rejects.toThrow(
      "This project has time entries or a running timer and is on an invoice or a draft, so it cannot be deleted.",
    );
    const invoice = await finaliseInvoice(database, owner, draft.id, render, "2026-12-01");
    await creditInvoice(database, owner, invoice.id, render, "2026-12-01");
    await deleteTimeEntry(database, owner, entry.id);

    await expect(deleteProject(database, owner, projectId)).rejects.toThrow("This project is on an invoice or a draft, so it cannot be deleted.");
  });

  it("forgets the projects remembered for calendar and activity suggestions, of every member", async () => {
    const colleague = await colleagueOf(database, identity, owner);
    const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };
    const calendar = fakeCalendar();
    const activity = fakeActivitySource();
    const sources = { activity, calendar: null };
    const first = calendarEvent({ title: "Standup", startsAt: "2026-12-18T08:45:00Z", endsAt: "2026-12-18T09:00:00Z" });
    const second = calendarEvent({ title: "Standup", startsAt: "2026-12-18T14:00:00Z", endsAt: "2026-12-18T14:15:00Z" });
    calendar.connect(colleague.userId, [first, second]);
    activity.connect(colleague.userId, [
      activityMoment({ at: "2026-12-18T09:02:00Z" }),
      activityMoment({ at: "2026-12-18T09:28:00Z" }),
      activityMoment({ at: "2026-12-18T16:02:00Z" }),
      activityMoment({ at: "2026-12-18T16:28:00Z" }),
    ]);
    const suggestedProjects = async () => [
      ...(await listCalendarSuggestions(database, colleague, calendar, day)).map((suggestion) => suggestion.projectId),
      ...(await listActivitySuggestions(database, colleague, sources, day)).suggestions.map((suggestion) => suggestion.projectId),
    ];
    await approveCalendarSuggestion(database, colleague, calendar, { ...day, eventId: first.id, projectId });
    const [block] = (await listActivitySuggestions(database, colleague, sources, day)).suggestions;
    await approveActivitySuggestion(database, colleague, sources, { ...day, id: block!.id, projectId });
    const remembered = await suggestedProjects();
    for (const { entries } of await listTimeEntries(database, colleague)) for (const { id } of entries) await deleteTimeEntry(database, colleague, id);

    await deleteProject(database, owner, projectId);

    expect(remembered).toEqual([projectId, projectId]);
    expect(await suggestedProjects()).toEqual([null, null]);
  });

  it("does not find a project of another workspace, one that is gone or one that never was", async () => {
    const stranger = await signUp();
    await expect(deleteProject(database, stranger, projectId)).rejects.toThrow(new ProjectNotFound());
    await deleteProject(database, owner, projectId);

    for (const id of [projectId, "not-a-uuid", randomUUID()]) await expect(deleteProject(database, owner, id)).rejects.toThrow(new ProjectNotFound());
  });

  it("refuses a member", async () => {
    const member = await colleagueOf(database, identity, owner);

    await expect(deleteProject(database, member, projectId)).rejects.toThrow(Forbidden);
  });
});
