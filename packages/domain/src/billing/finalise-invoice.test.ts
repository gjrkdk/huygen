import { createHash, randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoiceLines, invoicePdfs, invoices, type Transaction } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { timeLinesOf } from "../../test/time-lines";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { listAuditRecords } from "../audit/list-audit-records";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeTimeEntry } from "../tracking/change-time-entry";
import { deleteTimeEntry } from "../tracking/delete-time-entry";
import { TimeEntryOnInvoice } from "../tracking/time-entry-on-invoice";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { deleteDraftInvoice } from "./delete-draft-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { getInvoice } from "./get-invoice";
import { getInvoicePdf } from "./get-invoice-pdf";
import { listInvoices } from "./list-invoices";
import { InvoiceFinalised, InvoiceNotFound } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const renderedAs: RenderInvoicePdf = async ({ invoice }) =>
  new TextEncoder().encode(`${invoice.status} ${invoice.number} ${invoice.datesThatApply.invoiceDate} ${randomUUID()}`);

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
  const project = await addProject(database, actor, {
    clientId: client.id,
    name: "Website",
    hourlyRate: { amount: 9550, currency: "EUR" },
  });
  return { actor, clientId: client.id, projectId: project.id };
}

async function draftIn({ actor, clientId, projectId }: Awaited<ReturnType<typeof workspace>>, date = "2026-11-03") {
  await addTimeEntry(database, actor, { projectId, date, duration: "1:30" });
  return createDraftInvoice(database, actor, { clientId, from: date, to: date }, "2026-12-10");
}

function finalise(actor: Actor, invoiceId: string, today = "2026-12-10") {
  return finaliseInvoice(database, actor, invoiceId, renderedAs, today);
}

describe("finaliseInvoice", () => {
  it("gives the draft the first number of the invoice date's year and fixes today and the payment term as its dates", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    const finalised = await finalise(ours.actor, draft.id, "2026-12-10");

    expect(finalised).toMatchObject({
      id: draft.id,
      status: "finalised",
      number: "2026-0001",
      invoiceDate: "2026-12-10",
      dueDate: "2026-12-24",
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-24" },
    });
    expect(await getInvoice(database, ours.actor, draft.id, "2027-03-01")).toMatchObject({
      status: "finalised",
      number: "2026-0001",
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-24" },
    });
  });

  it("numbers the invoices of a year consecutively and starts a new series in the year of a chosen invoice date", async () => {
    const ours = await workspace();
    const first = await draftIn(ours, "2026-11-03");
    const second = await draftIn(ours, "2026-11-04");
    const nextYear = await draftIn(ours, "2026-11-05");
    const third = await draftIn(ours, "2026-11-06");
    await changeDraftInvoice(database, ours.actor, nextYear.id, { invoiceDate: "2027-01-02", dueDate: "2027-02-01" }, "2026-12-10");

    const numbers = [];
    for (const draft of [first, second, nextYear, third]) numbers.push((await finalise(ours.actor, draft.id)).number);

    expect(numbers).toEqual(["2026-0001", "2026-0002", "2027-0001", "2026-0003"]);
    expect(await getInvoice(database, ours.actor, nextYear.id, "2026-12-10")).toMatchObject({
      invoiceDate: "2027-01-02",
      dueDate: "2027-02-01",
    });
  });

  it("keeps a series per workspace", async () => {
    const ours = await workspace();
    const theirs = await workspace();
    await finalise(ours.actor, (await draftIn(ours)).id);

    expect((await finalise(theirs.actor, (await draftIn(theirs)).id)).number).toBe("2026-0001");
  });

  it("gives two drafts that are finalised at the same time two numbers without a gap", async () => {
    const ours = await workspace();
    const drafts = [await draftIn(ours, "2026-11-03"), await draftIn(ours, "2026-11-04")];

    const finalised = await Promise.all(drafts.map((draft) => finalise(ours.actor, draft.id)));

    expect(finalised.map((invoice) => invoice.number).toSorted()).toEqual(["2026-0001", "2026-0002"]);
  });

  it("finalises a draft once, also when it is finalised twice at the same time", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    const outcomes = await Promise.allSettled([finalise(ours.actor, draft.id), finalise(ours.actor, draft.id)]);

    expect(outcomes.map((outcome) => outcome.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find((outcome) => outcome.status === "rejected")).toMatchObject({ reason: expect.any(InvoiceFinalised) });
    expect((await finalise(ours.actor, (await draftIn(ours, "2026-11-04")).id)).number).toBe("2026-0002");
  });

  it("leaves the draft and the series untouched when the PDF cannot be made", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await expect(
      finaliseInvoice(database, ours.actor, draft.id, () => Promise.reject(new Error("no PDF")), "2026-12-10"),
    ).rejects.toThrow("no PDF");

    expect(await getInvoice(database, ours.actor, draft.id, "2026-12-10")).toMatchObject({ status: "draft", number: null });
    expect((await finalise(ours.actor, draft.id)).number).toBe("2026-0001");
  });

  it("writes the finalising to the audit log with the values before and after and the hash of the PDF", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await finalise(ours.actor, draft.id, "2026-12-10");

    const [record] = (await listAuditRecords(database, ours.actor, draft.id)).filter(({ action }) => action === "invoice.finalised");
    expect(record).toMatchObject({
      actorUserId: ours.actor.userId,
      before: { status: "draft", number: null, invoiceDate: null, dueDate: null },
      after: {
        status: "finalised",
        number: "2026-0001",
        invoiceDate: "2026-12-10",
        dueDate: "2026-12-24",
        taxName: "VAT",
        pdfSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    });
  });

  it("does not finalise the invoice of another workspace", async () => {
    const ours = await workspace();
    const theirs = await workspace();
    const draft = await draftIn(ours);

    await expect(finalise(theirs.actor, draft.id)).rejects.toThrow(InvoiceNotFound);
    await expect(finalise(theirs.actor, "not-a-uuid")).rejects.toThrow(InvoiceNotFound);
    expect((await getInvoice(database, ours.actor, draft.id, "2026-12-10")).status).toBe("draft");
  });
});

describe("getInvoicePdf", () => {
  it("renders a draft each time it is downloaded, with today's date when it has none of its own", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    const { content, invoice } = await getInvoicePdf(database, ours.actor, draft.id, renderedAs, "2026-12-11");

    expect(new TextDecoder().decode(content)).toMatch(/^draft null 2026-12-11 /);
    expect(invoice).toMatchObject({ status: "draft", number: null, period: { from: "2026-11-03", to: "2026-11-03" } });
  });

  it("does not serve the PDF of another workspace's invoice", async () => {
    const ours = await workspace();
    const theirs = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours)).id);

    await expect(getInvoicePdf(database, theirs.actor, invoice.id, renderedAs, "2026-12-10")).rejects.toThrow(InvoiceNotFound);
  });
});

describe("a finalised invoice", () => {
  async function finalisedInvoice() {
    const ours = await workspace();
    const draft = await draftIn(ours);
    return { ...ours, invoice: await finalise(ours.actor, draft.id) };
  }

  it("cannot be changed, deleted or finalised again through the use cases", async () => {
    const { actor, invoice } = await finalisedInvoice();

    await expect(changeDraftInvoice(database, actor, invoice.id, { includesTimeSpecification: false }, "2026-12-10")).rejects.toThrow(
      InvoiceFinalised,
    );
    await expect(deleteDraftInvoice(database, actor, invoice.id)).rejects.toThrow(InvoiceFinalised);
    await expect(finalise(actor, invoice.id)).rejects.toThrow(InvoiceFinalised);
    expect(await getInvoice(database, actor, invoice.id, "2026-12-10")).toMatchObject({
      status: "finalised",
      includesTimeSpecification: true,
    });
  });

  it("cannot be changed or deleted by a direct query as the application role, nor its lines or its PDF", async () => {
    const { actor, projectId, invoice, ...ours } = await finalisedInvoice();
    const draft = await draftIn({ actor, projectId, ...ours }, "2026-11-04");
    const newLine = {
      workspaceId: actor.workspaceId,
      kind: "time" as const,
      projectId,
      projectName: "Website",
      description: "Website",
      minutes: 60,
      rateAmount: 9550,
      rateCurrency: "EUR",
      amount: 9550,
      vatRateBasisPoints: 2100,
      taxCategory: "S" as const,
    };
    const attempts = [
      (transaction: Transaction) =>
        transaction.update(invoices).set({ dueDate: "2027-12-31" }).where(eq(invoices.id, invoice.id)),
      (transaction: Transaction) =>
        transaction.update(invoices).set({ status: "draft", number: null }).where(eq(invoices.id, invoice.id)),
      (transaction: Transaction) => transaction.delete(invoices).where(eq(invoices.id, invoice.id)),
      (transaction: Transaction) =>
        transaction.update(invoiceLines).set({ amount: 1 }).where(eq(invoiceLines.invoiceId, invoice.id)),
      (transaction: Transaction) =>
        transaction.delete(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id)),
      (transaction: Transaction) =>
        transaction.update(invoiceLines).set({ invoiceId: draft.id, position: 9 }).where(eq(invoiceLines.invoiceId, invoice.id)),
      (transaction: Transaction) =>
        transaction.update(invoiceLines).set({ invoiceId: invoice.id, position: 9 }).where(eq(invoiceLines.invoiceId, draft.id)),
      (transaction: Transaction) => transaction.insert(invoiceLines).values({ ...newLine, invoiceId: invoice.id, position: 9 }),
      (transaction: Transaction) =>
        transaction.update(invoicePdfs).set({ content: new Uint8Array([1]) }).where(eq(invoicePdfs.invoiceId, invoice.id)),
      (transaction: Transaction) =>
        transaction.delete(invoicePdfs).where(eq(invoicePdfs.invoiceId, invoice.id)),
    ];

    for (const attempt of attempts) {
      await expect(inWorkspace(database, actor.workspaceId, attempt)).rejects.toMatchObject({
        cause: { message: expect.stringMatching(/cannot/) },
      });
    }
    expect(await getInvoice(database, actor, invoice.id, "2026-12-10")).toEqual({ ...invoice, laterInvoice: null, sends: [], progress: "finalised", paidOn: null });
  });

  it("cannot be made by a direct query as the application role without a stored PDF", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await expect(
      inWorkspace(database, ours.actor.workspaceId, (transaction) =>
        transaction
          .update(invoices)
          .set({ status: "finalised", number: "2026-0099", invoiceDate: "2026-12-10", dueDate: "2026-12-24", taxName: "VAT" })
          .where(eq(invoices.id, draft.id)),
      ),
    ).rejects.toThrow(/has no stored PDF/);
    expect((await getInvoice(database, ours.actor, draft.id, "2026-12-10")).status).toBe("draft");
  });

  it("is listed with its number, client, invoice date, total and status, next to the drafts", async () => {
    const ours = await workspace();
    const invoice = await finalise(ours.actor, (await draftIn(ours, "2026-11-03")).id);
    const draft = await draftIn(ours, "2026-11-04");

    expect(await listInvoices(database, ours.actor)).toEqual([
      {
        id: draft.id,
        status: "draft",
        number: null,
        client: { id: ours.clientId, name: "Acme" },
        period: { from: "2026-11-04", to: "2026-11-04" },
        invoiceDate: null,
        language: "en",
        currency: "EUR",
        total: { amount: 17333, currency: "EUR" },
        progress: "draft",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
      {
        id: invoice.id,
        status: "finalised",
        number: "2026-0001",
        client: { id: ours.clientId, name: "Acme" },
        period: { from: "2026-11-03", to: "2026-11-03" },
        invoiceDate: "2026-12-10",
        language: "en",
        currency: "EUR",
        total: { amount: 17333, currency: "EUR" },
        progress: "finalised",
        paidOn: null,
        sends: [],
        peppolStatus: null,
      },
    ]);
  });

  it("serves the PDF made at finalising, unchanged, with the hash that was stored", async () => {
    const { actor, invoice } = await finalisedInvoice();
    const [record] = (await listAuditRecords(database, actor, invoice.id)).filter(({ action }) => action === "invoice.finalised");

    const first = await getInvoicePdf(database, actor, invoice.id, renderedAs, "2027-01-15");
    const second = await getInvoicePdf(database, actor, invoice.id, renderedAs, "2027-02-15");

    expect(new TextDecoder().decode(first.content)).toMatch(/^finalised 2026-0001 2026-12-10 /);
    expect(second.content).toEqual(first.content);
    expect(createHash("sha256").update(first.content).digest("hex")).toBe((record!.after as { pdfSha256: string }).pdfSha256);
    expect(first.invoice).toMatchObject({ status: "finalised", number: "2026-0001" });
  });

  it("keeps the tax name it was finalised with when the workspace's tax name changes later", async () => {
    const { actor, invoice } = await finalisedInvoice();

    await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "BTW", paymentTermDays: 30 });

    expect(invoice.taxName).toBe("VAT");
    expect((await getInvoice(database, actor, invoice.id, "2027-01-15")).taxName).toBe("VAT");
  });

  it("keeps the PDF made at finalising when the tax name and the company details change later", async () => {
    const { actor, invoice } = await finalisedInvoice();
    const before = await getInvoicePdf(database, actor, invoice.id, renderedAs, "2027-01-15");

    await updateWorkspaceSettings(database, actor, {
      companyName: "Studio Renamed",
      country: "BE",
      defaultVatRate: "6",
      taxName: "BTW",
      companyRegistrationNumber: "0123456789",
      paymentTermDays: 30,
    });

    expect((await getInvoicePdf(database, actor, invoice.id, renderedAs, "2027-01-15")).content).toEqual(before.content);
  });

  it("is the only kind of invoice that can get a stored PDF, also by a direct query as the application role", async () => {
    const ours = await workspace();
    const draft = await draftIn(ours);

    await expect(
      inWorkspace(database, ours.actor.workspaceId, (transaction) =>
        transaction
          .insert(invoicePdfs)
          .values({ workspaceId: ours.actor.workspaceId, invoiceId: draft.id, content: new Uint8Array([1]), sha256: "0".repeat(64) }),
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/a draft cannot get one/) } });
  });

  it("keeps its time entries locked", async () => {
    const { actor, projectId, invoice } = await finalisedInvoice();
    const [entry] = timeLinesOf(invoice)[0]!.entries;

    await expect(
      changeTimeEntry(database, actor, entry!.id, { projectId, date: "2026-11-03", duration: "2:00" }),
    ).rejects.toThrow(TimeEntryOnInvoice);
    await expect(deleteTimeEntry(database, actor, entry!.id)).rejects.toThrow(TimeEntryOnInvoice);
  });
});
