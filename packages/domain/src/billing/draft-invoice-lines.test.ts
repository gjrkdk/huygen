import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { timeLinesOf } from "../../test/time-lines";
import { invalidFieldsOf } from "../../test/invalid-input";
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
import { deleteDraftInvoiceLine } from "./delete-draft-invoice-line";
import { getInvoice } from "./get-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import type { RenderInvoicePdf } from "./invoice-document";
import { InvoiceFinalised, InvoiceLineNotFound, InvoiceNotFound, LastInvoiceLine } from "./invoice-errors";
import { reorderDraftInvoiceLines } from "./reorder-draft-invoice-lines";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const address = { street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const euros = (amount: number) => ({ amount, currency: "EUR" as const });

async function signUp() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  return actor;
}

async function draftWithTwoLines(actor: Actor) {
  const client = await addClient(database, actor, { name: "Acme", ...address });
  const website = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(11000) });
  const app = await addProject(database, actor, { clientId: client.id, name: "App", hourlyRate: euros(8000) });
  const entries = [
    await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-02", duration: "3:45", note: "Design" }),
    await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-03", duration: "2:00" }),
    await addTimeEntry(database, actor, { projectId: app.id, date: "2026-11-04", duration: "1:00" }),
  ];
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });
  const [app_, website_] = timeLinesOf(draft);
  return { draft, appLine: app_!, websiteLine: website_!, entries };
}

describe("changeDraftInvoiceLine", () => {
  it("changes the description, hours, rate and VAT rate of a time line, and the amounts and totals follow", async () => {
    const actor = await signUp();
    const { draft, websiteLine, entries } = await draftWithTwoLines(actor);

    const changed = await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, {
      description: "Website redesign",
      duration: "5:20",
      rate: euros(9550),
      vatRate: "9",
    });

    expect(changed.lines[1]).toEqual({
      id: websiteLine.id,
      kind: "time",
      description: "Website redesign",
      project: websiteLine.project,
      task: null,
      minutes: 320,
      rate: euros(9550),
      amount: euros(50933),
      vatRate: 900,
      taxCategory: "S",
      original: { minutes: 345, rate: euros(11000) },
      entries: [
        { id: entries[0]!.id, date: "2026-11-02", durationMinutes: 225, note: "Design", invoicedMinutes: 225, person: "Ada Lovelace" },
        { id: entries[1]!.id, date: "2026-11-03", durationMinutes: 120, note: null, invoicedMinutes: 120, person: "Ada Lovelace" },
      ],
    });
    expect(changed.totals).toEqual({
      subtotal: euros(58933),
      vat: [
        { category: "S", rate: 2100, base: euros(8000), amount: euros(1680) },
        { category: "S", rate: 900, base: euros(50933), amount: euros(4584) },
      ],
      total: euros(65197),
    });
    expect(await getInvoice(database, actor, draft.id)).toEqual(changed);
  });
});

describe("a changed time line", () => {
  it("keeps the hours and rate it had before its first change, and its entries stay locked", async () => {
    const actor = await signUp();
    const { draft, websiteLine, entries } = await draftWithTwoLines(actor);

    await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { duration: "4:00" });
    const changed = await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { rate: euros(12000) });

    expect(changed.lines[1]).toMatchObject({
      minutes: 240,
      rate: euros(12000),
      amount: euros(48000),
      original: { minutes: 345, rate: euros(11000) },
    });
    await expect(
      changeTimeEntry(database, actor, entries[0]!.id, {
        projectId: websiteLine.project.id,
        date: "2026-11-02",
        duration: "1:00",
      }),
    ).rejects.toThrow(TimeEntryOnInvoice);
  });

  it("records its hours and rate also when only its description or only its VAT rate changes", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);

    await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { description: "Website redesign" });
    const changed = await changeDraftInvoiceLine(database, actor, draft.id, appLine.id, { vatRate: "9" });

    expect(timeLinesOf(changed).map(({ description, minutes, rate, amount, vatRate, original }) => ({
      description,
      minutes,
      rate,
      amount,
      vatRate,
      original,
    }))).toEqual([
      { description: "App", minutes: 60, rate: euros(8000), amount: euros(8000), vatRate: 900, original: { minutes: 60, rate: euros(8000) } },
      {
        description: "Website redesign",
        minutes: 345,
        rate: euros(11000),
        amount: euros(63250),
        vatRate: 2100,
        original: { minutes: 345, rate: euros(11000) },
      },
    ]);
  });

  it("takes both of two changes made at the same time", async () => {
    const actor = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(actor);

    await Promise.all([
      changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { duration: "4:00" }),
      changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { rate: euros(12000) }),
    ]);

    expect((await getInvoice(database, actor, draft.id)).lines[1]).toMatchObject({
      minutes: 240,
      rate: euros(12000),
      amount: euros(48000),
      original: { minutes: 345, rate: euros(11000) },
    });
    expect(await listAuditRecords(database, actor, draft.id)).toHaveLength(3);
  });

  it("is not marked as changed when nothing differs", async () => {
    const actor = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(actor);

    const unchanged = await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, {
      description: " Website ",
      duration: "5:45",
      rate: euros(11000),
      vatRate: "21",
    });

    expect(timeLinesOf(unchanged)[1]!.original).toBeNull();
    expect(await listAuditRecords(database, actor, draft.id)).toHaveLength(1);
  });
});

describe("changing a line", () => {
  it("is written to the audit log with the line before and after", async () => {
    const actor = await signUp();
    const { draft, appLine } = await draftWithTwoLines(actor);

    await changeDraftInvoiceLine(database, actor, draft.id, appLine.id, { description: "App support", vatRate: "0" });

    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toEqual({
      action: "invoice.line_changed",
      actorUserId: actor.userId,
      occurredAt: expect.any(Date),
      subjectId: draft.id,
      before: {
        lineId: appLine.id,
        kind: "time",
        description: "App",
        minutes: 60,
        rate: euros(8000),
        amount: euros(8000),
        vatRate: 2100,
        taxCategory: "S",
        original: null,
      },
      after: {
        lineId: appLine.id,
        kind: "time",
        description: "App support",
        minutes: 60,
        rate: euros(8000),
        amount: euros(8000),
        vatRate: 0,
        taxCategory: "Z",
        original: { minutes: 60, rate: euros(8000) },
      },
    });
  });

  it("refuses an empty description, unreadable hours, a negative rate, an unreadable VAT rate and a too large amount", async () => {
    const actor = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(actor);

    expect(
      await invalidFieldsOf(
        changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, {
          description: "  ",
          duration: "0:00",
          rate: euros(-100),
          vatRate: "101",
        }),
      ),
    ).toEqual({
      description: "Enter a description.",
      duration: "A duration must be more than zero.",
      rate: "An hourly rate cannot be negative.",
      vatRate: "Enter a tax rate from 0 to 100, with at most two decimals.",
    });
    expect(
      await invalidFieldsOf(
        changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { duration: "10000:01" }),
      ),
    ).toEqual({ duration: "A line cannot have more than 10000 hours." });
    expect(
      await invalidFieldsOf(
        changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, {
          duration: "9000:00",
          rate: euros(100_000_000),
        }),
      ),
    ).toEqual({ rate: "The rate and hours make the amount of this line too large." });
    expect((await getInvoice(database, actor, draft.id)).lines[1]).toEqual(websiteLine);
  });

  it("refuses a line that is not on the draft, and the drafts of another workspace", async () => {
    const actor = await signUp();
    const other = await signUp();
    const { draft, websiteLine } = await draftWithTwoLines(actor);
    const { draft: othersDraft } = await draftWithTwoLines(other);

    await expect(
      changeDraftInvoiceLine(database, actor, othersDraft.id, othersDraft.lines[0]!.id, { description: "Mine" }),
    ).rejects.toThrow(InvoiceNotFound);
    await expect(
      changeDraftInvoiceLine(database, actor, draft.id, othersDraft.lines[0]!.id, { description: "Mine" }),
    ).rejects.toThrow(InvoiceLineNotFound);
    await expect(changeDraftInvoiceLine(database, actor, draft.id, "line", { description: "Mine" })).rejects.toThrow(
      InvoiceLineNotFound,
    );
    await expect(changeDraftInvoiceLine(database, actor, "draft", websiteLine.id, { description: "Mine" })).rejects.toThrow(
      InvoiceNotFound,
    );
    expect((await getInvoice(database, other, othersDraft.id)).lines[0]!.description).toBe("App");
  });
});

describe("deleteDraftInvoiceLine", () => {
  it("takes the line off the draft and frees its entries, so they can be changed and put on a new draft", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine, entries } = await draftWithTwoLines(actor);

    const remaining = await deleteDraftInvoiceLine(database, actor, draft.id, websiteLine.id);

    expect(remaining.lines).toEqual([appLine]);
    expect(remaining.totals).toEqual({
      subtotal: euros(8000),
      vat: [{ category: "S", rate: 2100, base: euros(8000), amount: euros(1680) }],
      total: euros(9680),
    });
    await changeTimeEntry(database, actor, entries[1]!.id, {
      projectId: websiteLine.project.id,
      date: "2026-11-03",
      duration: "2:30",
    });
    const next = await createDraftInvoice(database, actor, {
      clientId: draft.client.id,
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(timeLinesOf(next).map((line) => [line.description, line.minutes])).toEqual([["Website", 375]]);
  });

  it("is written to the audit log with the line and its entries", async () => {
    const actor = await signUp();
    const { draft, appLine, entries } = await draftWithTwoLines(actor);

    await deleteDraftInvoiceLine(database, actor, draft.id, appLine.id);

    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toEqual({
      action: "invoice.line_deleted",
      actorUserId: actor.userId,
      occurredAt: expect.any(Date),
      subjectId: draft.id,
      before: {
        lineId: appLine.id,
        kind: "time",
        description: "App",
        minutes: 60,
        rate: euros(8000),
        amount: euros(8000),
        vatRate: 2100,
        taxCategory: "S",
        original: null,
        timeEntryIds: [entries[2]!.id],
      },
      after: null,
    });
  });

  it("keeps the last line of a draft, which is deleted as a whole instead", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);
    await deleteDraftInvoiceLine(database, actor, draft.id, appLine.id);

    await expect(deleteDraftInvoiceLine(database, actor, draft.id, websiteLine.id)).rejects.toThrow(LastInvoiceLine);
    await expect(deleteDraftInvoiceLine(database, actor, draft.id, appLine.id)).rejects.toThrow(InvoiceLineNotFound);
    expect((await getInvoice(database, actor, draft.id)).lines).toEqual([websiteLine]);
  });

  it("refuses the drafts of another workspace", async () => {
    const actor = await signUp();
    const other = await signUp();
    const { draft: othersDraft } = await draftWithTwoLines(other);

    await expect(deleteDraftInvoiceLine(database, actor, othersDraft.id, othersDraft.lines[0]!.id)).rejects.toThrow(
      InvoiceNotFound,
    );
    expect((await getInvoice(database, other, othersDraft.id)).lines).toHaveLength(2);
  });
});

describe("reorderDraftInvoiceLines", () => {
  it("puts the lines in the given order and keeps it", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);

    const reordered = await reorderDraftInvoiceLines(database, actor, draft.id, [websiteLine.id, appLine.id]);

    expect(reordered.lines).toEqual([websiteLine, appLine]);
    expect(await getInvoice(database, actor, draft.id)).toEqual(reordered);
    expect((await listAuditRecords(database, actor, draft.id)).at(-1)).toEqual({
      action: "invoice.lines_reordered",
      actorUserId: actor.userId,
      occurredAt: expect.any(Date),
      subjectId: draft.id,
      before: { lineIds: [appLine.id, websiteLine.id] },
      after: { lineIds: [websiteLine.id, appLine.id] },
    });
  });

  it("writes nothing to the audit log when the order stays the same", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);

    await reorderDraftInvoiceLines(database, actor, draft.id, [appLine.id, websiteLine.id]);

    expect(await listAuditRecords(database, actor, draft.id)).toHaveLength(1);
  });

  it("refuses an order that does not name every line of the draft once", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);
    const everyLineOnce = { lineIds: "Give every line of the draft once, in the new order." };

    for (const lineIds of [[appLine.id], [appLine.id, appLine.id], [appLine.id, websiteLine.id, randomUUID()]]) {
      expect(await invalidFieldsOf(reorderDraftInvoiceLines(database, actor, draft.id, lineIds))).toEqual(everyLineOnce);
    }
    expect((await getInvoice(database, actor, draft.id)).lines).toEqual([appLine, websiteLine]);
  });

  it("refuses the drafts of another workspace", async () => {
    const actor = await signUp();
    const other = await signUp();
    const { draft: othersDraft } = await draftWithTwoLines(other);
    const [first, second] = othersDraft.lines;

    await expect(reorderDraftInvoiceLines(database, actor, othersDraft.id, [second!.id, first!.id])).rejects.toThrow(
      InvoiceNotFound,
    );
    expect((await getInvoice(database, other, othersDraft.id)).lines).toEqual([first, second]);
  });
});

describe("the lines of a finalised invoice", () => {
  const render: RenderInvoicePdf = async () => new Uint8Array([1]);

  it("keep the changes made to the draft, and can no longer be changed, deleted or reordered", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine } = await draftWithTwoLines(actor);
    await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { description: "Website redesign", duration: "5:20" });
    await reorderDraftInvoiceLines(database, actor, draft.id, [websiteLine.id, appLine.id]);
    const finalised = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");

    expect(timeLinesOf(finalised).map(({ id, description, minutes, original }) => ({ id, description, minutes, original }))).toEqual([
      { id: websiteLine.id, description: "Website redesign", minutes: 320, original: { minutes: 345, rate: euros(11000) } },
      { id: appLine.id, description: "App", minutes: 60, original: null },
    ]);
    await expect(changeDraftInvoiceLine(database, actor, draft.id, appLine.id, { description: "Changed" })).rejects.toThrow(
      InvoiceFinalised,
    );
    await expect(deleteDraftInvoiceLine(database, actor, draft.id, appLine.id)).rejects.toThrow(InvoiceFinalised);
    await expect(reorderDraftInvoiceLines(database, actor, draft.id, [appLine.id, websiteLine.id])).rejects.toThrow(
      InvoiceFinalised,
    );
    expect((await getInvoice(database, actor, draft.id)).lines).toEqual(finalised.lines);
  });
});
