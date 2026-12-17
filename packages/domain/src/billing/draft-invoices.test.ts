import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoiceLines } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTask } from "../tracking/add-task";
import { changeProjectTasks } from "../tracking/change-project-tasks";
import { addTimeEntry } from "../tracking/add-time-entry";
import { addProjectRate } from "../tracking/add-project-rate";
import { changeTimeEntry } from "../tracking/change-time-entry";
import { deleteTimeEntry } from "../tracking/delete-time-entry";
import { claimTimeEntries } from "../tracking/invoiceable-time";
import { listTimeEntries } from "../tracking/list-time-entries";
import { TimeEntryOnInvoice } from "../tracking/time-entry-on-invoice";
import { startTimer } from "../tracking/start-timer";
import { timeLinesOf } from "../../test/time-lines";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { createDraftInvoice } from "./create-draft-invoice";
import { deleteDraftInvoice } from "./delete-draft-invoice";
import { getInvoice } from "./get-invoice";
import { listInvoices } from "./list-invoices";
import { InvoiceNotFound, NothingToInvoice } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" as const });

function signUp() {
  return identity
    .signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })
    .then(({ actor }) => actor);
}

async function clientWithProject(actor: Actor, clientName = "Acme", projectName = "Website", amount = 9550) {
  const client = await addClient(database, actor, { name: clientName, ...address });
  const project = await addProject(database, actor, {
    clientId: client.id,
    name: projectName,
    hourlyRate: { amount, currency: "EUR" },
    startsOn: "2026-01-01",
  });
  return { client, project };
}

function log(actor: Actor, projectId: string, date: string, duration: string, note?: string) {
  return addTimeEntry(database, actor, { projectId, date, duration, note });
}

describe("createDraftInvoice", () => {
  it("puts every uninvoiced entry of the client's projects in the period on one line per project and rate", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
    const { client, project: website } = await clientWithProject(actor);
    const app = await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: euros(8000) });
    const { project: otherClients } = await clientWithProject(actor, "Globex", "Intranet");
    const first = await log(actor, website.id, "2026-11-01", "1:00", "Kick-off");
    const second = await log(actor, website.id, "2026-11-15", "0:20");
    await addProjectRate(database, actor, website.id, { hourlyRate: euros(12000), startsOn: "2026-11-30" });
    const afterRateChange = await log(actor, website.id, "2026-11-30", "2:00", "Launch");
    const onApp = await log(actor, app.id, "2026-11-10", "1:30");
    await log(actor, website.id, "2026-10-31", "1:00");
    await log(actor, website.id, "2026-12-01", "1:00");
    await log(actor, otherClients.id, "2026-11-10", "3:00");

    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(draft).toEqual({
      id: expect.any(String),
      status: "draft",
      progress: "draft",
      paidOn: null,
      sends: [],
      taxName: "VAT",
      number: null,
      creditNote: null,
      creditedInvoice: null,
      client: { id: client.id, name: "Acme" },
      period: { from: "2026-11-01", to: "2026-11-30" },
      invoiceDate: null,
      dueDate: null,
      includesTimeSpecification: true,
      includesPeople: false,
      taxTreatment: { kind: "standard" },
      language: "en",
      currency: "EUR",
      taxMention: null,
      nationalVat: null,
      vatNumbers: { seller: null, client: null },
      paymentTermDays: 30,
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2027-01-09" },
      laterInvoice: null,
      eInvoice: null,
      eInvoiceFormat: "peppol-bis-3",
      sellerContactMissing: true,
      lines: [
        {
          id: expect.any(String),
          kind: "time",
          description: "App",
          project: { id: app.id, name: "App" },
          task: null,
          original: null,
          minutes: 90,
          rate: euros(8000),
          amount: euros(12000),
          vatRate: 2100,
          taxCategory: "S",
          entries: [{ id: onApp.id, date: "2026-11-10", durationMinutes: 90, note: null, invoicedMinutes: 90, person: "Ada Lovelace" }],
        },
        {
          id: expect.any(String),
          kind: "time",
          description: "Website",
          project: { id: website.id, name: "Website" },
          task: null,
          original: null,
          minutes: 80,
          rate: euros(9550),
          amount: euros(12733),
          vatRate: 2100,
          taxCategory: "S",
          entries: [
            { id: first.id, date: "2026-11-01", durationMinutes: 60, note: "Kick-off", invoicedMinutes: 60, person: "Ada Lovelace" },
            { id: second.id, date: "2026-11-15", durationMinutes: 20, note: null, invoicedMinutes: 20, person: "Ada Lovelace" },
          ],
        },
        {
          id: expect.any(String),
          kind: "time",
          description: "Website",
          project: { id: website.id, name: "Website" },
          task: null,
          original: null,
          minutes: 120,
          rate: euros(12000),
          amount: euros(24000),
          vatRate: 2100,
          taxCategory: "S",
          entries: [{ id: afterRateChange.id, date: "2026-11-30", durationMinutes: 120, note: "Launch", invoicedMinutes: 120, person: "Ada Lovelace" }],
        },
      ],
      totals: {
        subtotal: euros(48733),
        vat: [{ category: "S", rate: 2100, base: euros(48733), amount: euros(10234) }],
        total: euros(58967),
      },
    });
  });
});

describe("createDraftInvoice with tasks", () => {
  it("makes one line per project, task and rate, and keeps entries on a task that is not billable off the invoice", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const design = await addTask(database, actor, { name: "Design", billable: true });
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });
    await changeProjectTasks(database, actor, project.id, [design.id, meeting.id]);
    const withoutTask = await log(actor, project.id, "2026-11-02", "1:00");
    const onDesign = await addTimeEntry(database, actor, {
      projectId: project.id,
      taskId: design.id,
      date: "2026-11-03",
      duration: "2:00",
    });
    await addTimeEntry(database, actor, { projectId: project.id, taskId: meeting.id, date: "2026-11-04", duration: "3:00" });

    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(timeLinesOf(draft).map((line) => [line.task, line.minutes, line.entries.map((entry) => entry.id)])).toEqual([
      [null, 60, [withoutTask.id]],
      [{ id: design.id, name: "Design" }, 120, [onDesign.id]],
    ]);
    expect(timeLinesOf(await getInvoice(database, actor, draft.id, "2026-12-10")).map((line) => line.task?.name ?? null)).toEqual([null, "Design"]);
  });

  it("does not count time on a task that is not billable as uninvoiced time", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const meeting = await addTask(database, actor, { name: "Meeting", billable: false });
    await changeProjectTasks(database, actor, project.id, [meeting.id]);
    await addTimeEntry(database, actor, { projectId: project.id, taskId: meeting.id, date: "2026-11-04", duration: "3:00" });

    await expect(
      createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10"),
    ).rejects.toBeInstanceOf(NothingToInvoice);
  });
});

describe("an entry on a draft", () => {
  it("is not put on a later draft, which takes only the entries that are not on an invoice yet", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const claimed = await log(actor, project.id, "2026-11-02", "1:00");
    const november = { clientId: client.id, from: "2026-11-01", to: "2026-11-30" };
    await createDraftInvoice(database, actor, november, "2026-12-10");
    const later = await log(actor, project.id, "2026-11-03", "2:00");

    const draft = await createDraftInvoice(database, actor, november, "2026-12-10");

    expect(timeLinesOf(draft).flatMap((line) => line.entries.map((entry) => entry.id))).toEqual([later.id]);
    expect(timeLinesOf(draft).flatMap((line) => line.entries.map((entry) => entry.id))).not.toContain(claimed.id);
  });

  it("leaves nothing to invoice, so no second draft is made for the same time", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    await log(actor, project.id, "2026-11-02", "1:00");
    const november = { clientId: client.id, from: "2026-11-01", to: "2026-11-30" };
    await createDraftInvoice(database, actor, november, "2026-12-10");

    await expect(createDraftInvoice(database, actor, november, "2026-12-10")).rejects.toThrow(
      new Error("There is no uninvoiced time for this client in this period."),
    );
  });

  it("is claimed by only one of two drafts made at the same time", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const entry = await log(actor, project.id, "2026-11-02", "1:00");
    const november = { clientId: client.id, from: "2026-11-01", to: "2026-11-30" };

    const outcomes = await Promise.allSettled([
      createDraftInvoice(database, actor, november, "2026-12-10"),
      createDraftInvoice(database, actor, november, "2026-12-10"),
    ]);

    const made = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const refused = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(made).toHaveLength(1);
    expect(timeLinesOf(made[0]!.value)[0]!.entries.map((onLine) => onLine.id)).toEqual([entry.id]);
    expect(refused.map((outcome) => outcome.reason)).toEqual([expect.any(NothingToInvoice)]);
  });

  it("cannot be claimed for another invoice line", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const entry = await log(actor, project.id, "2026-11-02", "1:00");
    await log(actor, project.id, "2026-12-02", "1:00");
    await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
    const december = await createDraftInvoice(database, actor, {
      clientId: client.id,
      from: "2026-12-01",
      to: "2026-12-31",
    }, "2026-12-10");

    const claimingAgain = inWorkspace(database, actor.workspaceId, async (transaction) => {
      const [decemberLine] = await transaction
        .select({ id: invoiceLines.id })
        .from(invoiceLines)
        .where(eq(invoiceLines.invoiceId, december.id));
      await claimTimeEntries(transaction, actor.workspaceId, decemberLine!.id, [{ id: entry.id, invoicedMinutes: 60 }]);
    });

    await expect(claimingAgain).rejects.toThrow(TimeEntryOnInvoice);
  });
});

describe("a running entry", () => {
  it("is not uninvoiced time, so it alone leaves nothing to invoice", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    await startTimer(database, actor, { projectId: project.id, date: "2026-11-02" });

    await expect(
      createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10"),
    ).rejects.toThrow(NothingToInvoice);
  });

  it("stays off a draft that takes the stopped entries of its period", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const stopped = await log(actor, project.id, "2026-11-02", "1:00");
    const running = await startTimer(database, actor, { projectId: project.id, date: "2026-11-03" });

    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(timeLinesOf(draft).flatMap((line) => line.entries.map((entry) => entry.id))).toEqual([stopped.id]);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries)).toContainEqual(
      expect.objectContaining({ id: running.id, onInvoice: false, durationMinutes: null }),
    );
  });
});

describe("creating a draft", () => {
  it("is written to the audit log with the lines, their entries and the totals", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const entry = await log(actor, project.id, "2026-11-02", "1:30");

    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(await listAuditRecords(database, actor, draft.id)).toEqual([
      {
        action: "invoice.draft_created",
        actorUserId: actor.userId,
        occurredAt: expect.any(Date),
        subjectId: draft.id,
        before: null,
        after: {
          clientId: client.id,
          period: { from: "2026-11-01", to: "2026-11-30" },
          taxTreatment: { kind: "standard" },
          language: "en",
          currency: "EUR",
          lines: [
            {
              kind: "time",
              description: "Website",
              projectId: project.id,
              taskId: null,
              minutes: 90,
              rate: euros(9550),
              amount: euros(14325),
              vatRate: 2100,
              taxCategory: "S",
              timeEntryIds: [entry.id],
            },
          ],
          totals: {
            subtotal: euros(14325),
            vat: [{ category: "S", rate: 2100, base: euros(14325), amount: euros(3008) }],
            total: euros(17333),
          },
        },
      },
    ]);
  });

  it("refuses a missing client, unreadable dates and a period that ends before it starts", async () => {
    const actor = await signUp();

    expect(await invalidFieldsOf(createDraftInvoice(database, actor, { clientId: "", from: "1 Nov", to: "" }, "2026-12-10"))).toEqual({
      clientId: "Choose a client.",
      from: "Enter the first day of the period, such as 2026-11-01.",
      to: "Enter the last day of the period, such as 2026-11-30.",
    });
    expect(
      await invalidFieldsOf(
        createDraftInvoice(database, actor, { clientId: randomUUID(), from: "2026-11-30", to: "2026-11-01" }, "2026-12-10"),
      ),
    ).toEqual({ to: "The last day of the period cannot be before the first." });
    expect(
      await invalidFieldsOf(
        createDraftInvoice(database, actor, { clientId: randomUUID(), from: "2026-11-01", to: "2026-11-30" }, "2026-12-10"),
      ),
    ).toEqual({ clientId: "Choose a client." });
  });
});

describe("listInvoices", () => {
  it("shows the drafts, newest first, with client, period and total", async () => {
    const actor = await signUp();
    const { client: acme, project: website } = await clientWithProject(actor);
    const { client: globex, project: intranet } = await clientWithProject(actor, "Globex", "Intranet", 10000);
    await log(actor, website.id, "2026-11-02", "1:00");
    await log(actor, intranet.id, "2026-10-12", "3:00");
    const first = await createDraftInvoice(database, actor, { clientId: acme.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
    const second = await createDraftInvoice(database, actor, { clientId: globex.id, from: "2026-10-01", to: "2026-10-31" }, "2026-12-10");

    expect(await listInvoices(database, actor)).toEqual([
      {
        id: second.id,
        status: "draft",
        number: null,
        client: { id: globex.id, name: "Globex" },
        period: { from: "2026-10-01", to: "2026-10-31" },
        invoiceDate: null,
        language: "en",
        currency: "EUR",
        total: euros(36300),
        progress: "draft",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
      {
        id: first.id,
        status: "draft",
        number: null,
        client: { id: acme.id, name: "Acme" },
        period: { from: "2026-11-01", to: "2026-11-30" },
        invoiceDate: null,
        language: "en",
        currency: "EUR",
        total: euros(11556),
        progress: "draft",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
    ]);
  });
});

describe("getInvoice", () => {
  it("shows a draft with its lines and the entries under each line", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    await log(actor, project.id, "2026-11-02", "1:00");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(await getInvoice(database, actor, draft.id, "2026-12-10")).toEqual(draft);
  });

  it("names the tax of a workspace outside the EU for the totals: VAT for a new workspace, and the chosen name after a change", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    await log(actor, project.id, "2026-11-02", "1:00");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    expect(draft.taxName).toBe("VAT");
    await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NO", defaultVatRate: "25", taxName: "MVA", paymentTermDays: 30 });
    expect((await getInvoice(database, actor, draft.id, "2026-12-10")).taxName).toBe("MVA");
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the invoice %j", async (id) => {
    await expect(getInvoice(database, await signUp(), id, "2026-12-10")).rejects.toThrow(new InvoiceNotFound());
  });
});

describe("deleteDraftInvoice", () => {
  it("removes the draft, so it is neither listed nor shown, and puts its entries on a new draft", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const entry = await log(actor, project.id, "2026-11-02", "1:00");
    const november = { clientId: client.id, from: "2026-11-01", to: "2026-11-30" };
    const draft = await createDraftInvoice(database, actor, november, "2026-12-10");

    await deleteDraftInvoice(database, actor, draft.id);

    expect(await listInvoices(database, actor)).toEqual([]);
    await expect(getInvoice(database, actor, draft.id, "2026-12-10")).rejects.toThrow(new InvoiceNotFound());
    const again = await createDraftInvoice(database, actor, november, "2026-12-10");
    expect(timeLinesOf(again).flatMap((line) => line.entries.map((onLine) => onLine.id))).toEqual([entry.id]);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("does not find the invoice %j", async (id) => {
    await expect(deleteDraftInvoice(database, await signUp(), id)).rejects.toThrow(new InvoiceNotFound());
  });

  it("deletes the draft once when it is deleted twice at the same time", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    await log(actor, project.id, "2026-11-02", "1:00");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    const outcomes = await Promise.allSettled([
      deleteDraftInvoice(database, actor, draft.id),
      deleteDraftInvoice(database, actor, draft.id),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason] : []))).toEqual([
      expect.any(InvoiceNotFound),
    ]);
    expect((await listAuditRecords(database, actor, draft.id)).map((record) => record.action)).toEqual([
      "invoice.draft_created",
      "invoice.draft_deleted",
    ]);
  });

  it("frees its entries, so they can be changed and deleted again", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const changing = await log(actor, project.id, "2026-11-02", "1:00");
    const deleting = await log(actor, project.id, "2026-11-03", "1:00");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    await deleteDraftInvoice(database, actor, draft.id);

    expect(await changeTimeEntry(database, actor, changing.id, { projectId: project.id, date: "2026-11-02", duration: "2:00" })).toMatchObject({
      durationMinutes: 120,
      onInvoice: false,
    });
    await deleteTimeEntry(database, actor, deleting.id);
    expect((await listTimeEntries(database, actor)).flatMap((day) => day.entries.map((entry) => entry.id))).toEqual([
      changing.id,
    ]);
  });
});

describe("deleting a draft", () => {
  it("is written to the audit log with the lines, their entries and the totals it had", async () => {
    const actor = await signUp();
    const { client, project } = await clientWithProject(actor);
    const entry = await log(actor, project.id, "2026-11-02", "1:30");
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");

    await deleteDraftInvoice(database, actor, draft.id);

    expect((await listAuditRecords(database, actor, draft.id)).map(({ action, before, after }) => ({ action, before, after }))).toEqual([
      { action: "invoice.draft_created", before: null, after: expect.anything() },
      {
        action: "invoice.draft_deleted",
        before: {
          clientId: client.id,
          period: { from: "2026-11-01", to: "2026-11-30" },
          taxTreatment: { kind: "standard" },
          language: "en",
          currency: "EUR",
          lines: [
            {
              kind: "time",
              description: "Website",
              projectId: project.id,
              taskId: null,
              minutes: 90,
              rate: euros(9550),
              amount: euros(14325),
              vatRate: 2100,
              taxCategory: "S",
              timeEntryIds: [entry.id],
            },
          ],
          totals: {
            subtotal: euros(14325),
            vat: [{ category: "S", rate: 2100, base: euros(14325), amount: euros(3008) }],
            total: euros(17333),
          },
        },
        after: null,
      },
    ]);
  });
});

describe("the invoices of another workspace", () => {
  it("are neither listed, shown nor deleted, and their clients and time cannot be invoiced", async () => {
    const theirs = await signUp();
    const { client, project } = await clientWithProject(theirs);
    await log(theirs, project.id, "2026-11-02", "1:00");
    const november = { clientId: client.id, from: "2026-11-01", to: "2026-11-30" };
    const ours = await signUp();

    expect(await invalidFieldsOf(createDraftInvoice(database, ours, november, "2026-12-10"))).toEqual({ clientId: "Choose a client." });
    const draft = await createDraftInvoice(database, theirs, november, "2026-12-10");
    expect(await listInvoices(database, ours)).toEqual([]);
    await expect(getInvoice(database, ours, draft.id, "2026-12-10")).rejects.toThrow(new InvoiceNotFound());
    await expect(deleteDraftInvoice(database, ours, draft.id)).rejects.toThrow(new InvoiceNotFound());
    expect(await listInvoices(database, theirs)).toHaveLength(1);
    expect(await getInvoice(database, theirs, draft.id, "2026-12-10")).toEqual(draft);
  });
});
