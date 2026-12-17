import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { listAuditRecords } from "../audit/list-audit-records";
import { Forbidden, createIdentity, type Actor } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { changeInvoiceNumbering, getInvoiceNumbering } from "./invoice-numbering";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

async function signUp() {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

const today = "2026-12-10";

async function finaliseADraft(actor: Actor, invoiceDate = today) {
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  const client = await addClient(database, actor, {
    name: "Acme",
    street: "Keizersgracht 1",
    postalCode: "1015 CJ",
    city: "Amsterdam",
    country: "NL",
  });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "1:30" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-03", to: "2026-11-03" }, today);
  const render = async () => new TextEncoder().encode(randomUUID());
  return finaliseInvoice(database, actor, draft.id, render, invoiceDate);
}

describe("getInvoiceNumbering", () => {
  it("numbers a new workspace in a series per year, starting at 1", async () => {
    const actor = await signUp();

    expect(await getInvoiceNumbering(database, actor, today)).toEqual({
      prefix: null,
      nextNumber: 1,
      nextInvoiceNumber: "2026-0001",
    });
  });
});

describe("changeInvoiceNumbering", () => {
  it("switches to one continuous series with a prefix of the user's own", async () => {
    const actor = await signUp();

    const saved = await changeInvoiceNumbering(database, actor, { prefix: "INV-" }, today);

    expect(saved).toEqual({ prefix: "INV-", nextNumber: 1, nextInvoiceNumber: "INV-0001" });
    expect(await getInvoiceNumbering(database, actor, "2027-01-04")).toEqual(saved);
  });

  it("continues a series from the next number the user sets", async () => {
    const actor = await signUp();

    const saved = await changeInvoiceNumbering(database, actor, { prefix: null, nextNumber: 214 }, today);

    expect(saved).toEqual({ prefix: null, nextNumber: 214, nextInvoiceNumber: "2026-0214" });
    expect(await getInvoiceNumbering(database, actor, today)).toEqual(saved);
    expect(await getInvoiceNumbering(database, actor, "2027-01-04")).toMatchObject({ nextInvoiceNumber: "2027-0001" });
  });

  it("refuses a next number at or below one already used in the series", async () => {
    const actor = await signUp();
    await changeInvoiceNumbering(database, actor, { prefix: null, nextNumber: 41 }, today);
    await finaliseADraft(actor);

    for (const nextNumber of [41, 12]) {
      expect(await invalidFieldsOf(changeInvoiceNumbering(database, actor, { prefix: null, nextNumber }, today))).toEqual({
        nextNumber: "Invoice 2026-0041 is already used. Choose a next number above 41.",
      });
    }
    expect(await getInvoiceNumbering(database, actor, today)).toMatchObject({ nextNumber: 42 });
  });

  it("lets the user set the next number back down, as long as it stays above the numbers used", async () => {
    const actor = await signUp();
    await finaliseADraft(actor);
    await changeInvoiceNumbering(database, actor, { prefix: null, nextNumber: 900 }, today);

    const saved = await changeInvoiceNumbering(database, actor, { prefix: null, nextNumber: 2 }, today);

    expect(saved).toMatchObject({ nextInvoiceNumber: "2026-0002" });
  });

  it("gives a finalised invoice the next number of the prefix series, whatever the year", async () => {
    const actor = await signUp();
    await changeInvoiceNumbering(database, actor, { prefix: "HU/", nextNumber: 1305 }, today);

    const invoice = await finaliseADraft(actor, "2027-02-01");

    expect(invoice.number).toBe("HU/1305");
    expect(await getInvoiceNumbering(database, actor, "2028-06-01")).toMatchObject({ nextInvoiceNumber: "HU/1306" });
  });

  it("starts a series per year again where it left off when the user switches back", async () => {
    const actor = await signUp();
    await finaliseADraft(actor);
    await changeInvoiceNumbering(database, actor, { prefix: "INV-" }, today);

    const saved = await changeInvoiceNumbering(database, actor, { prefix: null }, today);

    expect(saved).toEqual({ prefix: null, nextNumber: 2, nextInvoiceNumber: "2026-0002" });
  });

  it("writes the numbering before and after a change to the audit log", async () => {
    const actor = await signUp();

    await changeInvoiceNumbering(database, actor, { prefix: "INV-", nextNumber: 8 }, today);

    expect(await listAuditRecords(database, actor, actor.workspaceId)).toEqual([
      expect.objectContaining({
        action: "workspace.invoice_numbering_changed",
        actorUserId: actor.userId,
        before: { prefix: null, nextNumber: 1, nextInvoiceNumber: "2026-0001" },
        after: { prefix: "INV-", nextNumber: 8, nextInvoiceNumber: "INV-0008" },
      }),
    ]);
  });

  it("writes no audit record when nothing changes", async () => {
    const actor = await signUp();
    await changeInvoiceNumbering(database, actor, { prefix: "INV-", nextNumber: 8 }, today);

    await changeInvoiceNumbering(database, actor, { prefix: "INV-" }, today);
    await changeInvoiceNumbering(database, actor, { prefix: "INV-", nextNumber: 8 }, today);

    expect(await listAuditRecords(database, actor, actor.workspaceId)).toHaveLength(1);
  });

  it.each([
    ["", "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit."],
    ["2026-", "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit."],
    ["INV1", "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit."],
    ["INV #", "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit."],
    ["ABCDEFGHIJKLMNOPQRSTU", "Enter a prefix of up to 20 letters, digits and the signs - / . _ with at least one letter, not ending in a digit."],
  ])("refuses the prefix %j", async (prefix, problem) => {
    const actor = await signUp();

    expect(await invalidFieldsOf(changeInvoiceNumbering(database, actor, { prefix }, today))).toEqual({ prefix: problem });
    expect(await getInvoiceNumbering(database, actor, today)).toMatchObject({ prefix: null });
  });

  it.each([0, -3, 1.5, 1_000_000_000])("refuses %s as the next number", async (nextNumber) => {
    const actor = await signUp();

    expect(await invalidFieldsOf(changeInvoiceNumbering(database, actor, { prefix: null, nextNumber }, today))).toEqual({
      nextNumber: "Enter a whole number from 1 to 999999999.",
    });
  });

  it("refuses a member, who may not change the workspace", async () => {
    const owner = await signUp();
    const member: Actor = { ...owner, role: "member" };

    await expect(changeInvoiceNumbering(database, member, { prefix: "INV-" }, today)).rejects.toThrow(Forbidden);
    expect(await getInvoiceNumbering(database, owner, today)).toMatchObject({ prefix: null });
  });

  it("leaves another workspace's numbering untouched", async () => {
    const ours = await signUp();
    const theirs = await signUp();

    await changeInvoiceNumbering(database, ours, { prefix: null, nextNumber: 77 }, today);

    expect(await getInvoiceNumbering(database, theirs, today)).toEqual({ prefix: null, nextNumber: 1, nextInvoiceNumber: "2026-0001" });
  });
});
