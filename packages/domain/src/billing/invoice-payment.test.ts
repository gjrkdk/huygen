import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoicePayments, type Transaction } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { InvalidInput } from "../invalid-input";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceNotFound, InvoiceNotPayable } from "./invoice-errors";
import { clearInvoicePayment } from "./clear-invoice-payment";
import { markInvoiceAsPaid } from "./mark-invoice-as-paid";
import { listInvoices } from "./list-invoices";
import { markInvoiceAsSent } from "./mark-invoice-as-sent";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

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

const antwerp = {
  name: "Antwerpen NV",
  street: "Meir 1",
  postalCode: "2000",
  city: "Antwerpen",
  country: "BE",
  vatNumber: "BE0987654321",
};

const dueDate = "2026-12-31";

async function draftInvoice() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, ghent);
  return draftInvoiceIn(actor);
}

async function draftInvoiceIn(actor: Actor, date = "2026-11-03") {
  const { id: clientId } = await addClient(database, actor, { ...antwerp, name: `Antwerpen ${randomUUID()}` });
  const project = await addProject(database, actor, { clientId, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date, duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId, from: "2026-11-01", to: "2026-11-30" }, "2026-12-01");
  return { actor, draftId: draft.id };
}

async function finalisedInvoice() {
  const { actor, draftId } = await draftInvoice();
  const invoice = await finaliseInvoice(database, actor, draftId, renderedAs, "2026-12-01");
  expect(invoice.dueDate).toBe(dueDate);
  return { actor, invoiceId: invoice.id };
}

async function sentInvoice() {
  const { actor, invoiceId } = await finalisedInvoice();
  await markInvoiceAsSent(database, actor, invoiceId, "2026-12-02");
  return { actor, invoiceId };
}

async function progressOn(actor: Parameters<typeof getInvoice>[1], invoiceId: string, today: string) {
  return (await getInvoice(database, actor, invoiceId, today)).progress;
}

describe("markInvoiceAsPaid", () => {
  it("makes a sent invoice paid on the payment date", async () => {
    const { actor, invoiceId } = await sentInvoice();

    const paid = await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    expect(paid).toMatchObject({ paidOn: "2026-12-10", progress: "paid" });
    expect(await getInvoice(database, actor, invoiceId, "2026-12-11")).toMatchObject({ paidOn: "2026-12-10", progress: "paid" });
  });

  it("makes a finalised invoice that was not sent paid", async () => {
    const { actor, invoiceId } = await finalisedInvoice();

    const paid = await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-05" }, "2026-12-05");

    expect(paid.progress).toBe("paid");
  });

  it("changes the payment date of an invoice that is already paid", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    const changed = await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-09" }, "2026-12-11");

    expect(changed.paidOn).toBe("2026-12-09");
  });

  it("refuses a payment date that is not a calendar date", async () => {
    const { actor, invoiceId } = await sentInvoice();

    await expect(markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-02-30" }, "2026-12-11")).rejects.toThrow(InvalidInput);
    expect((await getInvoice(database, actor, invoiceId, "2026-12-11")).paidOn).toBeNull();
  });

  it("refuses a draft", async () => {
    const { actor, draftId } = await draftInvoice();

    await expect(markInvoiceAsPaid(database, actor, draftId, { paidOn: "2026-12-10" }, "2026-12-11")).rejects.toThrow(InvoiceNotPayable);
  });

  it("refuses a credit note", async () => {
    const { actor, invoiceId } = await sentInvoice();
    const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");

    await expect(markInvoiceAsPaid(database, actor, creditNote.id, { paidOn: "2026-12-10" }, "2026-12-11")).rejects.toThrow(
      InvoiceNotPayable,
    );
  });

  it("refuses an invoice of another workspace", async () => {
    const { invoiceId } = await sentInvoice();
    const { actor: other } = await sentInvoice();

    await expect(markInvoiceAsPaid(database, other, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11")).rejects.toThrow(
      InvoiceNotFound,
    );
  });

  it("writes an audit record in the same transaction", async () => {
    const { actor, invoiceId } = await sentInvoice();

    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    const records = (await listAuditRecords(database, actor, invoiceId)).filter(({ action }) => action === "invoice.marked_as_paid");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ before: { paidOn: null }, after: { paidOn: "2026-12-10" } });
  });
});

describe("clearInvoicePayment", () => {
  it("makes a paid invoice unpaid again", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    const cleared = await clearInvoicePayment(database, actor, invoiceId, "2026-12-11");

    expect(cleared).toMatchObject({ paidOn: null, progress: "sent" });
  });

  it("refuses a draft and a credit note", async () => {
    const { actor, draftId } = await draftInvoice();
    const { actor: other, invoiceId } = await sentInvoice();
    const creditNote = await creditInvoice(database, other, invoiceId, renderedAs, "2026-12-03");

    await expect(clearInvoicePayment(database, actor, draftId, "2026-12-11")).rejects.toThrow(InvoiceNotPayable);
    await expect(clearInvoicePayment(database, other, creditNote.id, "2026-12-11")).rejects.toThrow(InvoiceNotPayable);
  });

  it("writes an audit record in the same transaction", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    await clearInvoicePayment(database, actor, invoiceId, "2026-12-11");

    const records = (await listAuditRecords(database, actor, invoiceId)).filter(({ action }) => action === "invoice.payment_cleared");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ before: { paidOn: "2026-12-10" }, after: { paidOn: null } });
  });
});

describe("the payment of a credited invoice", () => {
  it("is set and cleared, and the credited invoice is paid and never overdue", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");

    const paid = await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2027-01-01");
    expect(paid).toMatchObject({ status: "credited", paidOn: "2026-12-10", progress: "paid" });

    const cleared = await clearInvoicePayment(database, actor, invoiceId, "2027-01-01");
    expect(cleared).toMatchObject({ status: "credited", paidOn: null, progress: "sent" });
  });
});

describe("a payment made by a direct query as the application role", () => {
  async function workspaceWithEveryKind() {
    const { actor, invoiceId } = await sentInvoice();
    const { id: creditNoteId } = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");
    const { draftId } = await draftInvoiceIn(actor);
    const { id: paidId } = await finaliseInvoice(database, actor, (await draftInvoiceIn(actor, "2026-11-04")).draftId, renderedAs, "2026-12-01");
    return { actor, creditNoteId, draftId, paidId };
  }

  const direct = (actor: { workspaceId: string }, query: (transaction: Transaction) => Promise<unknown>) =>
    inWorkspace(database, actor.workspaceId, query);

  it("is stored for a finalised invoice", async () => {
    const { actor, paidId } = await workspaceWithEveryKind();

    await direct(actor, (transaction) => transaction.insert(invoicePayments).values({ workspaceId: actor.workspaceId, invoiceId: paidId, paidOn: "2026-12-10" }));

    expect((await getInvoice(database, actor, paidId, "2026-12-11")).paidOn).toBe("2026-12-10");
  });

  it("is refused for a draft and a credit note, on insert and on update", async () => {
    const { actor, creditNoteId, draftId, paidId } = await workspaceWithEveryKind();
    await markInvoiceAsPaid(database, actor, paidId, { paidOn: "2026-12-10" }, "2026-12-11");

    for (const invoiceId of [draftId, creditNoteId]) {
      await expect(
        direct(actor, (transaction) => transaction.insert(invoicePayments).values({ workspaceId: actor.workspaceId, invoiceId, paidOn: "2026-12-10" })),
      ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/Only a finalised invoice can be paid/) } });
      await expect(
        direct(actor, (transaction) => transaction.update(invoicePayments).set({ invoiceId }).where(eq(invoicePayments.invoiceId, paidId))),
      ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/Only a finalised invoice can be paid/) } });
    }
    expect((await getInvoice(database, actor, paidId, "2026-12-11")).paidOn).toBe("2026-12-10");
    expect((await getInvoice(database, actor, creditNoteId, "2026-12-11")).paidOn).toBeNull();
  });
});

describe("a payment that does not change", () => {
  it("writes no audit record when an unpaid invoice is cleared or a paid one gets the same date", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await clearInvoicePayment(database, actor, invoiceId, "2026-12-11");
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    const records = (await listAuditRecords(database, actor, invoiceId)).filter(({ action }) =>
      ["invoice.marked_as_paid", "invoice.payment_cleared"].includes(action),
    );
    expect(records.map(({ action }) => action)).toEqual(["invoice.marked_as_paid"]);
  });
});

describe("the progress of an invoice", () => {
  it("is draft for a draft and finalised for an invoice that was not sent, also past its due date", async () => {
    const { actor, draftId } = await draftInvoice();
    const { actor: other, invoiceId } = await finalisedInvoice();

    expect(await progressOn(actor, draftId, "2027-02-01")).toBe("draft");
    expect(await progressOn(other, invoiceId, "2027-01-01")).toBe("finalised");
  });

  it("is sent up to and on the due date, and overdue from the day after", async () => {
    const { actor, invoiceId } = await sentInvoice();

    expect(await progressOn(actor, invoiceId, "2026-12-30")).toBe("sent");
    expect(await progressOn(actor, invoiceId, dueDate)).toBe("sent");
    expect(await progressOn(actor, invoiceId, "2027-01-01")).toBe("overdue");
  });

  it("is paid rather than overdue once paid, even when paid after the due date", async () => {
    const { actor, invoiceId } = await sentInvoice();

    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2027-01-05" }, "2027-01-05");

    expect(await progressOn(actor, invoiceId, "2027-01-06")).toBe("paid");
  });

  it("is overdue again when the payment is cleared after the due date", async () => {
    const { actor, invoiceId } = await sentInvoice();
    await markInvoiceAsPaid(database, actor, invoiceId, { paidOn: "2026-12-10" }, "2026-12-11");

    const cleared = await clearInvoicePayment(database, actor, invoiceId, "2027-01-01");

    expect(cleared.progress).toBe("overdue");
  });

  it("is never overdue for a credited invoice or a credit note", async () => {
    const { actor, invoiceId } = await sentInvoice();
    const creditNote = await creditInvoice(database, actor, invoiceId, renderedAs, "2026-12-03");
    await markInvoiceAsSent(database, actor, creditNote.id, "2026-12-03");

    expect(await progressOn(actor, invoiceId, "2027-02-01")).toBe("sent");
    expect(await progressOn(actor, creditNote.id, "2027-02-01")).toBe("sent");
  });

  it("is listed for every invoice, on the given day", async () => {
    const { actor, invoiceId } = await sentInvoice();

    expect((await listInvoices(database, actor, {}, dueDate))[0]).toMatchObject({ id: invoiceId, progress: "sent", paidOn: null });
    expect((await listInvoices(database, actor, {}, "2027-01-01"))[0]).toMatchObject({ id: invoiceId, progress: "overdue" });
  });
});

describe("listInvoices filtered on progress", () => {
  async function workspaceWithEveryProgress() {
    const { actor, draftId } = await draftInvoice();
    const client = await addClient(database, actor, { ...antwerp, name: "Brussel NV" });
    const project = await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: { amount: 10000, currency: "EUR" } });
    async function invoiceFor(date: string) {
      await addTimeEntry(database, actor, { projectId: project.id, date, duration: "1:00" });
      const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: date, to: date }, "2026-12-01");
      return (await finaliseInvoice(database, actor, draft.id, renderedAs, "2026-12-01")).id;
    }
    const finalised = await invoiceFor("2026-11-10");
    const overdue = await invoiceFor("2026-11-11");
    const paid = await invoiceFor("2026-11-12");
    const credited = await invoiceFor("2026-11-13");
    for (const id of [overdue, paid, credited]) await markInvoiceAsSent(database, actor, id, "2026-12-02");
    await markInvoiceAsPaid(database, actor, paid, { paidOn: "2026-12-20" }, "2026-12-20");
    const creditNote = (await creditInvoice(database, actor, credited, renderedAs, "2026-12-03")).id;
    await markInvoiceAsSent(database, actor, creditNote, "2026-12-03");
    return { actor, draftId, finalised, overdue, paid, credited, creditNote };
  }

  it("keeps the open invoices: sent and not paid, overdue or not, without credited invoices and credit notes", async () => {
    const { actor, overdue } = await workspaceWithEveryProgress();

    expect((await listInvoices(database, actor, { progress: "open" }, dueDate)).map(({ id }) => id)).toEqual([overdue]);
    expect((await listInvoices(database, actor, { progress: "open" }, "2027-01-01")).map(({ id }) => id)).toEqual([overdue]);
  });

  it("keeps the overdue invoices", async () => {
    const { actor, overdue } = await workspaceWithEveryProgress();

    expect((await listInvoices(database, actor, { progress: "overdue" }, "2027-01-01")).map(({ id }) => id)).toEqual([overdue]);
    expect(await listInvoices(database, actor, { progress: "overdue" }, dueDate)).toEqual([]);
  });

  it("keeps every invoice without a filter", async () => {
    const { actor } = await workspaceWithEveryProgress();

    expect(await listInvoices(database, actor, {}, "2027-01-01")).toHaveLength(6);
  });
});
