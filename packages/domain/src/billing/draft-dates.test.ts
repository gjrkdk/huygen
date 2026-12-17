import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeClient } from "../tracking/change-client";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { getInvoice } from "./get-invoice";
import { InvoiceNotFound } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const client = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

async function workspaceWithDraft(clientPaymentTermDays: number | null = 14) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  const added = await addClient(database, actor, { ...client, paymentTermDays: clientPaymentTermDays });
  const project = await addProject(database, actor, {
    clientId: added.id,
    name: "Website",
    hourlyRate: { amount: 9550, currency: "EUR" },
  });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "1:30" });
  const draft = await createDraftInvoice(database, actor, { clientId: added.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
  return { actor, draft, clientId: added.id };
}

function datesOf(actor: Actor, invoiceId: string, today: string) {
  return getInvoice(database, actor, invoiceId, today).then(
    ({ invoiceDate, dueDate, includesTimeSpecification, paymentTermDays, datesThatApply }) => ({
      invoiceDate,
      dueDate,
      includesTimeSpecification,
      paymentTermDays,
      datesThatApply,
    }),
  );
}

describe("the dates of a new draft", () => {
  it("are not chosen, so the invoice date is today and the due date follows from the client's payment term", async () => {
    const { actor, draft } = await workspaceWithDraft(14);

    expect(await datesOf(actor, draft.id, "2026-12-25")).toEqual({
      invoiceDate: null,
      dueDate: null,
      includesTimeSpecification: true,
      paymentTermDays: 14,
      datesThatApply: { invoiceDate: "2026-12-25", dueDate: "2027-01-08" },
    });
  });

  it("follow from the workspace's payment term when the client has none of its own", async () => {
    const { actor, draft, clientId } = await workspaceWithDraft(14);
    await changeClient(database, actor, clientId, { ...client, paymentTermDays: null });

    expect((await datesOf(actor, draft.id, "2026-02-10")).datesThatApply).toEqual({
      invoiceDate: "2026-02-10",
      dueDate: "2026-03-12",
    });
  });
});

describe("changeDraftInvoice", () => {
  it("sets an invoice date and a due date of the user's choice, which then apply", async () => {
    const { actor, draft } = await workspaceWithDraft(14);

    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-12-01", dueDate: "2026-12-05" }, "2026-12-10");

    expect(await datesOf(actor, draft.id, "2026-12-10")).toEqual({
      invoiceDate: "2026-12-01",
      dueDate: "2026-12-05",
      includesTimeSpecification: true,
      paymentTermDays: 14,
      datesThatApply: { invoiceDate: "2026-12-01", dueDate: "2026-12-05" },
    });
  });

  it("takes the due date from the payment term after a chosen invoice date", async () => {
    const { actor, draft } = await workspaceWithDraft(14);

    const changed = await changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-12-01" }, "2026-12-10");

    expect(changed.datesThatApply).toEqual({ invoiceDate: "2026-12-01", dueDate: "2026-12-15" });
  });

  it("clears a chosen date, so the default applies again, and keeps what is not given", async () => {
    const { actor, draft } = await workspaceWithDraft(14);
    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-12-01", dueDate: "2026-12-05" }, "2026-12-10");

    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: null }, "2026-12-10");

    expect(await datesOf(actor, draft.id, "2026-12-10")).toMatchObject({
      invoiceDate: null,
      dueDate: "2026-12-05",
      datesThatApply: { invoiceDate: "2026-12-10", dueDate: "2026-12-05" },
    });
  });

  it("leaves the time specification out and puts it back", async () => {
    const { actor, draft } = await workspaceWithDraft();

    await changeDraftInvoice(database, actor, draft.id, { includesTimeSpecification: false }, "2026-12-10");
    expect((await datesOf(actor, draft.id, "2026-12-10")).includesTimeSpecification).toBe(false);

    await changeDraftInvoice(database, actor, draft.id, { includesTimeSpecification: true }, "2026-12-10");
    expect((await datesOf(actor, draft.id, "2026-12-10")).includesTimeSpecification).toBe(true);
  });

  it("writes every change to the audit log with the values before and after", async () => {
    const { actor, draft } = await workspaceWithDraft();

    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-12-01" }, "2026-12-10");
    await changeDraftInvoice(database, actor, draft.id, { dueDate: "2027-01-31", includesTimeSpecification: false }, "2026-12-10");

    const records = await listAuditRecords(database, actor, draft.id);
    expect(records.slice(1).map(({ action, actorUserId, before, after }) => ({ action, actorUserId, before, after }))).toEqual([
      {
        action: "invoice.draft_changed",
        actorUserId: actor.userId,
        before: { invoiceDate: null, dueDate: null, includesTimeSpecification: true, includesPeople: false },
        after: { invoiceDate: "2026-12-01", dueDate: null, includesTimeSpecification: true, includesPeople: false },
      },
      {
        action: "invoice.draft_changed",
        actorUserId: actor.userId,
        before: { invoiceDate: "2026-12-01", dueDate: null, includesTimeSpecification: true, includesPeople: false },
        after: { invoiceDate: "2026-12-01", dueDate: "2027-01-31", includesTimeSpecification: false, includesPeople: false },
      },
    ]);
  });

  it("writes no audit record when nothing changes", async () => {
    const { actor, draft } = await workspaceWithDraft();

    await changeDraftInvoice(database, actor, draft.id, {}, "2026-12-10");
    await changeDraftInvoice(database, actor, draft.id, { invoiceDate: null, includesTimeSpecification: true }, "2026-12-10");

    expect((await listAuditRecords(database, actor, draft.id)).map((record) => record.action)).toEqual(["invoice.draft_created"]);
  });

  it("refuses a date that is not a calendar date, with a message per field", async () => {
    const { actor, draft } = await workspaceWithDraft();

    expect(
      await invalidFieldsOf(changeDraftInvoice(database, actor, draft.id, { invoiceDate: "2026-02-30", dueDate: "soon" }, "2026-12-10")),
    ).toEqual({
      invoiceDate: "Enter the invoice date, such as 2026-12-01, or leave it empty for the day you finalise.",
      dueDate: "Enter the due date, such as 2026-12-31, or leave it empty to follow the payment term.",
    });
    expect((await listAuditRecords(database, actor, draft.id)).map((record) => record.action)).toEqual(["invoice.draft_created"]);
  });

  it("does not change the draft of another workspace", async () => {
    const { actor, draft } = await workspaceWithDraft();
    const { actor: stranger } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    await expect(
      changeDraftInvoice(database, stranger, draft.id, { includesTimeSpecification: false }, "2026-12-10"),
    ).rejects.toThrow(InvoiceNotFound);
    await expect(changeDraftInvoice(database, stranger, "not-a-uuid", {}, "2026-12-10")).rejects.toThrow(InvoiceNotFound);
    expect((await datesOf(actor, draft.id, "2026-12-10")).includesTimeSpecification).toBe(true);
  });
});
