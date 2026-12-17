import { randomUUID } from "node:crypto";
import { and, asc, auditRecords, closeDatabase, createDatabase, eq, inWorkspace, type AuditAction, type BillingMode } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { colleagueOf } from "../../test/members";
import { testIdentityOptions } from "../../test/identity";
import type { Currency } from "../currency";
import { createDraftInvoice } from "../billing/create-draft-invoice";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { InvalidInput } from "../invalid-input";
import { addClient } from "./add-client";
import { addMemberRate } from "./add-member-rate";
import { MemberNotFound } from "../identity/person";
import { addProject } from "./add-project";
import { addProjectMemberRate } from "./add-project-member-rate";
import { addProjectRate } from "./add-project-rate";
import { addTask } from "./add-task";
import { addTaskRate } from "./add-task-rate";
import { addTimeEntry } from "./add-time-entry";
import { changeClient } from "./change-client";
import { changeProjectBillingMode } from "./change-project-billing-mode";
import { changeProjectTasks } from "./change-project-tasks";
import { previewClientCurrencyChange } from "./client-currency";
import { listProjects } from "./list-projects";
import { listTimeEntries } from "./list-time-entries";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function workspaceWithProject({ billingMode = "person" as BillingMode, currency = "EUR" as Currency } = {}) {
  const { actor: owner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  const client = await addClient(database, owner, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
    currency,
  });
  const project = await addProject(database, owner, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9000, currency },
    startsOn: "2026-01-01",
  });
  if (billingMode === "person") await changeProjectBillingMode(database, owner, project.id, { billingMode });
  const colleague = await colleagueOf(database, identity, owner, "admin");
  const member = await colleagueOf(database, identity, owner);
  return { owner, colleague, member, client, project };
}

function log(actor: Actor, projectId: string, date: string, taskId?: string) {
  return addTimeEntry(database, actor, { projectId, taskId, date, duration: "1" });
}

function auditOf(admin: Actor, action: AuditAction) {
  return inWorkspace(database, admin.workspaceId, (transaction) =>
    transaction
      .select()
      .from(auditRecords)
      .where(and(eq(auditRecords.workspaceId, admin.workspaceId), eq(auditRecords.action, action)))
      .orderBy(asc(auditRecords.occurredAt)),
  );
}

async function ratesOf(actor: Actor) {
  const entries = (await listTimeEntries(database, actor, { personId: actor.userId })).flatMap((day) => day.entries);
  return Object.fromEntries(entries.map((entry) => [`${entry.date}${entry.onInvoice ? " invoiced" : ""}`, entry.hourlyRate?.amount]));
}

describe("a person's rate on a project", () => {
  it("is set by an admin with a start date and shows on the project", async () => {
    const { owner, colleague, project } = await workspaceWithProject();

    const changed = await addProjectMemberRate(database, owner, project.id, colleague.userId, {
      hourlyRate: euros(15000),
      startsOn: "2026-03-01",
    });

    expect(changed.memberRates).toEqual([
      { person: { id: colleague.userId, name: expect.any(String) }, hourlyRate: euros(15000), startsOn: "2026-03-01" },
    ]);
    const [listed] = await listProjects(database, owner);
    expect(listed).toMatchObject({ memberRates: changed.memberRates });
  });

  it("is not shown to a member", async () => {
    const { owner, member, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, member.userId, { hourlyRate: euros(15000) });

    const [listed] = await listProjects(database, member);

    expect(listed).not.toHaveProperty("memberRates");
  });

  it("is changed by a rate of the same person with the same start date", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-03-01" });

    const changed = await addProjectMemberRate(database, owner, project.id, colleague.userId, {
      hourlyRate: euros(16000),
      startsOn: "2026-03-01",
    });

    expect(changed.memberRates).toMatchObject([{ hourlyRate: euros(16000), startsOn: "2026-03-01" }]);
  });

  it("cannot be set by a member", async () => {
    const { member, colleague, project } = await workspaceWithProject();

    await expect(
      addProjectMemberRate(database, member, project.id, colleague.userId, { hourlyRate: euros(15000) }),
    ).rejects.toThrow(Forbidden);
  });

  it("is refused for someone outside the workspace", async () => {
    const { owner, project } = await workspaceWithProject();
    const other = await workspaceWithProject();

    await expect(
      addProjectMemberRate(database, owner, project.id, other.member.userId, { hourlyRate: euros(15000) }),
    ).rejects.toThrow(MemberNotFound);
  });

  it("is refused on a project billing at the project rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject({ billingMode: "project" });

    const refusal = addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000) });

    await expect(refusal).rejects.toThrow(InvalidInput);
    await expect(refusal).rejects.toMatchObject({ fields: { billingMode: "A rate per person is set on a project billing by person." } });
  });

  it("is in the client's currency", async () => {
    const { owner, colleague, project } = await workspaceWithProject({ currency: "USD" });

    await expect(
      addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000) }),
    ).rejects.toMatchObject({ fields: { hourlyRate: "An hourly rate is in the client's currency, USD." } });
  });

  it("writes an audit record", async () => {
    const { owner, colleague, project } = await workspaceWithProject();

    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-03-01" });

    const [record] = await auditOf(owner, "project.member_rate_added");
    expect(record).toMatchObject({
      actorUserId: owner.userId,
      subjectId: project.id,
      before: null,
      after: { userId: colleague.userId, startsOn: "2026-03-01", hourlyRate: euros(15000), entriesWithNewRate: [] },
    });
  });
});

describe("the rate of an entry on a project billing by person", () => {
  it("is the person's rate on the project from its start date, winning over their default rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addMemberRate(database, owner, colleague.userId, { hourlyRate: euros(12000), startsOn: "2026-01-01" });
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    await log(colleague, project.id, "2026-05-31");
    await log(colleague, project.id, "2026-06-01");

    expect(await ratesOf(colleague)).toEqual({ "2026-05-31": 12000, "2026-06-01": 15000 });
  });

  it("is the project rate before the person's rate on the project starts, for a person without a default rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    await log(colleague, project.id, "2026-05-31");

    expect(await ratesOf(colleague)).toEqual({ "2026-05-31": 9000 });
  });

  it("is the task rate when the task has one", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    const task = await addTask(database, owner, { name: "Design", billable: true });
    await changeProjectTasks(database, owner, project.id, [task.id]);
    await addTaskRate(database, owner, project.id, task.id, { hourlyRate: euros(18000), startsOn: "2026-01-01" });
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });

    await log(colleague, project.id, "2026-06-01", task.id);

    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 18000 });
  });

  it("is the person's rate on that project only", async () => {
    const { owner, colleague, client, project } = await workspaceWithProject();
    const other = await addProject(database, owner, {
      clientId: client.id,
      name: "App",
      hourlyRate: euros(10000),
      startsOn: "2026-01-01",
    });
    await changeProjectBillingMode(database, owner, other.id, { billingMode: "person" });
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });

    await log(colleague, other.id, "2026-06-01");

    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 10000 });
  });

  it("is the project rate again when the project goes back to billing at the project rate", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await log(colleague, project.id, "2026-06-01");

    await changeProjectBillingMode(database, owner, project.id, { billingMode: "project" });
    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 9000 });

    await changeProjectBillingMode(database, owner, project.id, { billingMode: "person" });
    expect(await ratesOf(colleague)).toEqual({ "2026-06-01": 15000 });
  });
});

describe("a new rate of a person on a project", () => {
  it("gives the person's unbilled time on the project from its start date the new rate, and leaves invoiced and earlier time alone", async () => {
    const { owner, client, project } = await workspaceWithProject();
    await log(owner, project.id, "2026-06-10");
    await createDraftInvoice(database, owner, { clientId: client.id, from: "2026-06-01", to: "2026-06-30" });
    await log(owner, project.id, "2026-05-20");
    await log(owner, project.id, "2026-06-20");

    await addProjectMemberRate(database, owner, project.id, owner.userId, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({
      "2026-05-20": 9000,
      "2026-06-10 invoiced": 9000,
      "2026-06-20": 15000,
    });
    const [record] = await auditOf(owner, "project.member_rate_added");
    expect(record!.after).toMatchObject({ entriesWithNewRate: [{ date: "2026-06-20", previousHourlyRate: euros(9000) }] });
  });

  it("leaves the time of other people alone", async () => {
    const { owner, colleague, project } = await workspaceWithProject();
    await log(colleague, project.id, "2026-06-20");

    await addProjectMemberRate(database, owner, project.id, owner.userId, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    expect(await ratesOf(colleague)).toEqual({ "2026-06-20": 9000 });
  });

  it("does not change time covered by a later rate of the person on the project", async () => {
    const { owner, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, owner.userId, { hourlyRate: euros(16000), startsOn: "2026-07-01" });
    await log(owner, project.id, "2026-07-10");

    await addProjectMemberRate(database, owner, project.id, owner.userId, { hourlyRate: euros(15000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({ "2026-07-10": 16000 });
  });
});

describe("a new default rate or project rate", () => {
  it("leaves time at the person's rate on the project alone", async () => {
    const { owner, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, owner.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });
    await log(owner, project.id, "2026-06-20");

    await addMemberRate(database, owner, owner.userId, { hourlyRate: euros(12000), startsOn: "2026-06-01" });
    await addProjectRate(database, owner, project.id, { hourlyRate: euros(10000), startsOn: "2026-06-01" });

    expect(await ratesOf(owner)).toEqual({ "2026-06-20": 15000 });
  });
});

describe("a change of the client's currency", () => {
  it("moves the rates of people on its projects to the new currency as the same number, and counts them in the preview", async () => {
    const { owner, colleague, client, project } = await workspaceWithProject();
    await addProjectMemberRate(database, owner, project.id, colleague.userId, { hourlyRate: euros(15000), startsOn: "2026-01-01" });

    expect(await previewClientCurrencyChange(database, owner, client.id)).toMatchObject({ rates: 2 });
    await changeClient(database, owner, client.id, {
      name: "Acme",
      street: "Keizersgracht 1",
      postalCode: "1015 CJ",
      city: "Amsterdam",
      country: "NL",
      currency: "USD",
    });

    const [listed] = await listProjects(database, owner);
    expect(listed).toMatchObject({ memberRates: [{ hourlyRate: { amount: 15000, currency: "USD" } }] });
  });
});
