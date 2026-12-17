import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, creditedTimeEntries, eq, inWorkspace, invoices, type Transaction } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { timeLinesOf } from "../../test/time-lines";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeTimeEntry } from "../tracking/change-time-entry";
import { TimeEntryOnInvoice } from "../tracking/time-entry-on-invoice";
import { changeDraftInvoiceLine } from "./change-draft-invoice-line";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { deleteDraftInvoice } from "./delete-draft-invoice";
import { deleteDraftInvoiceLine } from "./delete-draft-invoice-line";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { getInvoicePdf } from "./get-invoice-pdf";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceCredited, InvoiceFinalised, InvoiceNotCreditable, InvoiceNotFound } from "./invoice-errors";
import { listInvoices } from "./list-invoices";
import { reorderDraftInvoiceLines } from "./reorder-draft-invoice-lines";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async ({ invoice }) =>
  new TextEncoder().encode(
    `${invoice.status} ${invoice.number} ${invoice.datesThatApply.invoiceDate} ${invoice.creditedInvoice?.number ?? ""} ${randomUUID()}`,
  );

async function workspace() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
    paymentTermDays: 14,
  });
  const website = await addProject(database, actor, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9550, currency: "EUR" },
  });
  const hosting = await addProject(database, actor, {
    clientId: client.id,
    name: "Hosting",
    hourlyRate: { amount: 3333, currency: "EUR" },
  });
  return { actor, clientId: client.id, websiteId: website.id, hostingId: hosting.id };
}

type Workspace = Awaited<ReturnType<typeof workspace>>;

async function finalisedInvoiceIn({ actor, clientId, websiteId, hostingId }: Workspace) {
  await addTimeEntry(database, actor, { projectId: websiteId, date: "2026-11-03", duration: "1:30", note: "Kick-off" });
  await addTimeEntry(database, actor, { projectId: websiteId, date: "2026-11-04", duration: "0:45" });
  await addTimeEntry(database, actor, { projectId: hostingId, date: "2026-11-05", duration: "0:07" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01");
}

function credit(actor: Actor, invoiceId: string, today = "2026-12-10") {
  return creditInvoice(database, actor, invoiceId, renderedAs, today);
}

describe("creditInvoice", () => {
  it("gives the credit note the tax name of the invoice it credits, also after the workspace's tax name changed", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);
    await updateWorkspaceSettings(database, ours.actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "BTW", paymentTermDays: 30 });

    const creditNote = await credit(ours.actor, invoice.id);

    expect(creditNote.taxName).toBe("VAT");
    expect((await getInvoice(database, ours.actor, creditNote.id, "2026-12-10")).taxName).toBe("VAT");
  });

  it("makes a finalised credit note with the next number, today's date and every line negated", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);

    const creditNote = await credit(ours.actor, invoice.id, "2026-12-10");

    expect(invoice.totals).toEqual({
      subtotal: { amount: 21877, currency: "EUR" },
      vat: [{ category: "S", rate: 2100, base: { amount: 21877, currency: "EUR" }, amount: { amount: 4594, currency: "EUR" } }],
      total: { amount: 26471, currency: "EUR" },
    });
    expect(creditNote).toMatchObject({
      status: "credit_note",
      number: "2026-0002",
      client: invoice.client,
      period: invoice.period,
      invoiceDate: "2026-12-10",
      dueDate: "2026-12-10",
      includesTimeSpecification: false,
      taxTreatment: { kind: "standard" },
      creditNote: null,
      creditedInvoice: { id: invoice.id, number: "2026-0001", invoiceDate: "2026-12-01" },
      totals: {
        subtotal: { amount: -21877, currency: "EUR" },
        vat: [{ category: "S", rate: 2100, base: { amount: -21877, currency: "EUR" }, amount: { amount: -4594, currency: "EUR" } }],
        total: { amount: -26471, currency: "EUR" },
      },
    });
    expect(creditNote.lines).toEqual(
      timeLinesOf(invoice).map((line) => ({
        id: expect.any(String),
        kind: "time",
        description: line.description,
        project: line.project,
        task: line.task,
        minutes: -line.minutes,
        rate: line.rate,
        amount: { ...line.amount, amount: -line.amount.amount },
        vatRate: line.vatRate,
        taxCategory: line.taxCategory,
        original: null,
        entries: [],
      })),
    );
    expect(creditNote.lines.map((line) => line.id)).not.toContain(invoice.lines[0]!.id);
    expect(creditNote).toMatchObject({ datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-10" } });
    expect(await getInvoice(database, ours.actor, creditNote.id, "2027-01-01")).toEqual({ ...creditNote, laterInvoice: null, sends: [], progress: "finalised", paidOn: null });
  });

  it("marks the original as credited by its credit note while it still shows the entries each line held", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);

    const creditNote = await credit(ours.actor, invoice.id);

    const original = await getInvoice(database, ours.actor, invoice.id, "2026-12-10");
    expect(original).toMatchObject({
      status: "credited",
      number: "2026-0001",
      creditNote: { id: creditNote.id, number: "2026-0002" },
      creditedInvoice: null,
    });
    expect(original.lines).toEqual(invoice.lines);
    expect(original.totals).toEqual(invoice.totals);
  });

  it("frees the original's time entries, so they can be changed and invoiced again", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);
    const [entry] = timeLinesOf(invoice).find((line) => line.project.name === "Website")!.entries;
    await credit(ours.actor, invoice.id);

    await changeTimeEntry(database, ours.actor, entry!.id, {
      projectId: ours.websiteId,
      date: "2026-11-03",
      duration: "2:00",
      note: "Kick-off",
    });
    const again = await createDraftInvoice(
      database,
      ours.actor,
      { clientId: ours.clientId, from: "2026-11-01", to: "2026-11-30" },
      "2026-12-10",
    );

    expect(timeLinesOf(again).flatMap((line) => line.entries.map(({ id, durationMinutes }) => ({ id, durationMinutes }))).toSorted(
      (a, b) => a.id.localeCompare(b.id),
    )).toEqual(
      timeLinesOf(invoice)
        .flatMap((line) => line.entries)
        .map(({ id, durationMinutes }) => ({ id, durationMinutes: id === entry!.id ? 120 : durationMinutes }))
        .toSorted((a, b) => a.id.localeCompare(b.id)),
    );
    const original = await getInvoice(database, ours.actor, invoice.id, "2026-12-10");
    expect(original.lines).toEqual(invoice.lines);
    expect((await finaliseInvoice(database, ours.actor, again.id, renderedAs, "2026-12-10")).number).toBe("2026-0003");
  });

  it("credits the lines as changed, reordered and deleted on the draft, and frees only the entries the invoice still lists", async () => {
    const ours = await workspace();
    const { actor, clientId, websiteId, hostingId } = ours;
    const app = await addProject(database, actor, { clientId, name: "App", hourlyRate: { amount: 8000, currency: "EUR" } });
    const kickOff = await addTimeEntry(database, actor, { projectId: websiteId, date: "2026-11-03", duration: "1:30" });
    const design = await addTimeEntry(database, actor, { projectId: websiteId, date: "2026-11-04", duration: "0:45" });
    const server = await addTimeEntry(database, actor, { projectId: hostingId, date: "2026-11-05", duration: "0:07" });
    const build = await addTimeEntry(database, actor, { projectId: app.id, date: "2026-11-06", duration: "1:00" });
    const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
    const [appLine, hostingLine, websiteLine] = draft.lines;
    const corrected = (projectId: string, date: string) => ({ projectId, date, duration: "0:30", note: "Corrected" });

    await changeDraftInvoiceLine(
      database,
      actor,
      draft.id,
      websiteLine!.id,
      { description: "Website redesign", duration: "2:00", rate: { amount: 10000, currency: "EUR" } },
      "2026-12-01",
    );
    await deleteDraftInvoiceLine(database, actor, draft.id, hostingLine!.id, "2026-12-01");
    await reorderDraftInvoiceLines(database, actor, draft.id, [websiteLine!.id, appLine!.id], "2026-12-01");
    await changeTimeEntry(database, actor, server.id, corrected(hostingId, "2026-11-05"));
    const invoice = await finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01");
    await expect(changeTimeEntry(database, actor, kickOff.id, corrected(websiteId, "2026-11-03"))).rejects.toThrow(
      TimeEntryOnInvoice,
    );

    const creditNote = await credit(actor, invoice.id);

    expect(timeLinesOf(invoice).map(({ description, minutes, original }) => ({ description, minutes, original }))).toEqual([
      { description: "Website redesign", minutes: 120, original: { minutes: 135, rate: { amount: 9550, currency: "EUR" } } },
      { description: "App", minutes: 60, original: null },
    ]);
    expect(creditNote.lines).toEqual([
      {
        id: expect.any(String),
        kind: "time",
        description: "Website redesign",
        project: { id: websiteId, name: "Website" },
        task: null,
        minutes: -120,
        rate: { amount: 10000, currency: "EUR" },
        amount: { amount: -20000, currency: "EUR" },
        vatRate: 2100,
        taxCategory: "S",
        original: null,
        entries: [],
      },
      {
        id: expect.any(String),
        kind: "time",
        description: "App",
        project: { id: app.id, name: "App" },
        task: null,
        minutes: -60,
        rate: { amount: 8000, currency: "EUR" },
        amount: { amount: -8000, currency: "EUR" },
        vatRate: 2100,
        taxCategory: "S",
        original: null,
        entries: [],
      },
    ]);
    expect(creditNote.lines.map(({ id }) => id)).not.toContain(websiteLine!.id);
    expect(creditNote.lines.map(({ id }) => id)).not.toContain(appLine!.id);
    expect(invoice.totals).toEqual({
      subtotal: { amount: 28000, currency: "EUR" },
      vat: [{ category: "S", rate: 2100, base: { amount: 28000, currency: "EUR" }, amount: { amount: 5880, currency: "EUR" } }],
      total: { amount: 33880, currency: "EUR" },
    });
    expect(creditNote.totals).toEqual({
      subtotal: { amount: -28000, currency: "EUR" },
      vat: [{ category: "S", rate: 2100, base: { amount: -28000, currency: "EUR" }, amount: { amount: -5880, currency: "EUR" } }],
      total: { amount: -33880, currency: "EUR" },
    });
    const original = await getInvoice(database, actor, invoice.id, "2026-12-10");
    expect(original.lines).toEqual(invoice.lines);
    expect(timeLinesOf(original).flatMap((line) => line.entries.map(({ id }) => id))).toEqual([kickOff.id, design.id, build.id]);
    const [credited] = (await listAuditRecords(database, actor, invoice.id)).filter(({ action }) => action === "invoice.credited");
    expect(credited?.after).toMatchObject({ freedTimeEntryIds: [kickOff.id, design.id, build.id] });
    await changeTimeEntry(database, actor, kickOff.id, corrected(websiteId, "2026-11-03"));
    await changeTimeEntry(database, actor, design.id, corrected(websiteId, "2026-11-04"));
    await changeTimeEntry(database, actor, build.id, corrected(app.id, "2026-11-06"));
    const again = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
    expect(timeLinesOf(again).flatMap((line) => line.entries.map(({ id }) => id)).toSorted()).toEqual(
      [kickOff.id, design.id, server.id, build.id].toSorted(),
    );
  });

  it("credits an invoice once, also when it is credited twice at the same time", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);

    const outcomes = await Promise.allSettled([credit(ours.actor, invoice.id), credit(ours.actor, invoice.id)]);

    expect(outcomes.map((outcome) => outcome.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find((outcome) => outcome.status === "rejected")).toMatchObject({ reason: expect.any(InvoiceCredited) });
    await expect(credit(ours.actor, invoice.id)).rejects.toThrow(InvoiceCredited);
    expect((await listInvoices(database, ours.actor)).map(({ number }) => number).toSorted()).toEqual(["2026-0001", "2026-0002"]);
  });

  it("does not credit a draft or a credit note, and a credit note cannot be changed or deleted", async () => {
    const ours = await workspace();
    const creditNote = await credit(ours.actor, (await finalisedInvoiceIn(ours)).id);
    await addTimeEntry(database, ours.actor, { projectId: ours.websiteId, date: "2026-10-01", duration: "1:00" });
    const draft = await createDraftInvoice(
      database,
      ours.actor,
      { clientId: ours.clientId, from: "2026-10-01", to: "2026-10-31" },
      "2026-12-10",
    );

    await expect(credit(ours.actor, draft.id)).rejects.toThrow(InvoiceNotCreditable);
    await expect(credit(ours.actor, creditNote.id)).rejects.toThrow(InvoiceNotCreditable);
    await expect(deleteDraftInvoice(database, ours.actor, creditNote.id)).rejects.toThrow(InvoiceFinalised);
    expect((await getInvoice(database, ours.actor, draft.id, "2026-12-10")).status).toBe("draft");
  });

  it("stores the credit note's PDF once and serves it unchanged", async () => {
    const ours = await workspace();
    const creditNote = await credit(ours.actor, (await finalisedInvoiceIn(ours)).id, "2026-12-10");

    const first = await getInvoicePdf(database, ours.actor, creditNote.id, renderedAs, "2027-01-01");
    const second = await getInvoicePdf(database, ours.actor, creditNote.id, renderedAs, "2027-02-01");

    expect(new TextDecoder().decode(first.content)).toMatch(/^credit_note 2026-0002 2026-12-10 2026-0001 /);
    expect(second.content).toEqual(first.content);
  });

  it("lists the credit note next to the credited invoice", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);
    const creditNote = await credit(ours.actor, invoice.id);

    expect(await listInvoices(database, ours.actor)).toEqual([
      {
        id: creditNote.id,
        status: "credit_note",
        number: "2026-0002",
        client: invoice.client,
        period: invoice.period,
        invoiceDate: "2026-12-10",
        language: "en",
        currency: "EUR",
        total: { amount: -26471, currency: "EUR" },
        progress: "finalised",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
      {
        id: invoice.id,
        status: "credited",
        number: "2026-0001",
        client: invoice.client,
        period: invoice.period,
        invoiceDate: "2026-12-01",
        language: "en",
        currency: "EUR",
        total: { amount: 26471, currency: "EUR" },
        progress: "finalised",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
    ]);
  });

  it("writes the crediting to the audit log with the credit note and the freed entries", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);

    const creditNote = await credit(ours.actor, invoice.id);

    const records = (await listAuditRecords(database, ours.actor, invoice.id)).filter(({ action }) => action === "invoice.credited");
    expect(records).toEqual([
      expect.objectContaining({
        actorUserId: ours.actor.userId,
        before: { status: "finalised", creditNote: null },
        after: {
          status: "credited",
          creditNote: {
            id: creditNote.id,
            number: "2026-0002",
            invoiceDate: "2026-12-10",
            pdfSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
            xmlSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
          },
          freedTimeEntryIds: timeLinesOf(invoice).flatMap((line) => line.entries.map((entry) => entry.id)),
        },
      }),
    ]);
    expect(await listAuditRecords(database, ours.actor, creditNote.id)).toEqual([
      expect.objectContaining({
        action: "invoice.credit_note_created",
        before: null,
        after: expect.objectContaining({
          status: "credit_note",
          number: "2026-0002",
          invoiceDate: "2026-12-10",
          taxName: "VAT",
          creditedInvoiceId: invoice.id,
          pdfSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
          xmlSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
          totals: creditNote.totals,
        }),
      }),
    ]);
  });

  it("keeps the credit note and the record of the credited entries unchanged, also for a direct query as the application role", async () => {
    const ours = await workspace();
    const invoice = await finalisedInvoiceIn(ours);
    const creditNote = await credit(ours.actor, invoice.id);
    await addTimeEntry(database, ours.actor, { projectId: ours.websiteId, date: "2026-10-01", duration: "1:00" });
    const draft = await createDraftInvoice(
      database,
      ours.actor,
      { clientId: ours.clientId, from: "2026-10-01", to: "2026-10-31" },
      "2026-12-10",
    );
    const attempts = [
      (transaction: Transaction) =>
        transaction.update(invoices).set({ dueDate: "2027-12-31" }).where(eq(invoices.id, creditNote.id)),
      (transaction: Transaction) => transaction.delete(invoices).where(eq(invoices.id, creditNote.id)),
      (transaction: Transaction) =>
        transaction.update(creditedTimeEntries).set({ durationMinutes: 1 }).where(eq(creditedTimeEntries.workspaceId, ours.actor.workspaceId)),
      (transaction: Transaction) =>
        transaction.delete(creditedTimeEntries).where(eq(creditedTimeEntries.workspaceId, ours.actor.workspaceId)),
      (transaction: Transaction) =>
        transaction
          .update(invoices)
          .set({ status: "credit_note", number: "2026-0099", invoiceDate: "2026-12-10", dueDate: "2026-12-10", creditedInvoiceId: draft.id })
          .where(eq(invoices.id, draft.id)),
    ];

    for (const attempt of attempts) {
      await expect(inWorkspace(database, ours.actor.workspaceId, attempt)).rejects.toMatchObject({
        cause: { message: expect.stringMatching(/cannot/) },
      });
    }
    expect(await getInvoice(database, ours.actor, invoice.id, "2026-12-10")).toMatchObject({ status: "credited", lines: invoice.lines });
  });

  it("does not credit the invoice of another workspace", async () => {
    const ours = await workspace();
    const theirs = await workspace();
    const invoice = await finalisedInvoiceIn(ours);

    await expect(credit(theirs.actor, invoice.id)).rejects.toThrow(InvoiceNotFound);
    await expect(credit(theirs.actor, "not-a-uuid")).rejects.toThrow(InvoiceNotFound);
    expect((await getInvoice(database, ours.actor, invoice.id, "2026-12-10")).status).toBe("finalised");
  });
});
