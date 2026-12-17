import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { timeLinesOf } from "../../test/time-lines";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { changeInvoiceRounding } from "../identity/invoice-rounding";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeTimeEntry } from "../tracking/change-time-entry";
import { changeDraftInvoiceLine } from "./change-draft-invoice-line";
import { createDraftInvoice } from "./create-draft-invoice";
import { deleteDraftInvoiceLine } from "./delete-draft-invoice-line";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { InvoiceFinalised, InvoiceNotFound, LastInvoiceLine, TimeEntryNotOnInvoice } from "./invoice-errors";
import { takeTimeEntryOffDraft } from "./take-time-entry-off-draft";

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
  const [appLine, websiteLine] = timeLinesOf(draft);
  return { draft, appLine: appLine!, websiteLine: websiteLine!, entries };
}

describe("takeTimeEntryOffDraft", () => {
  it("frees the entry, so it can be changed and invoiced again, and an unchanged line recalculates", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine, entries } = await draftWithTwoLines(actor);

    const after = await takeTimeEntryOffDraft(database, actor, draft.id, entries[1]!.id);

    expect(after.lines).toEqual([
      appLine,
      { ...websiteLine, minutes: 225, amount: euros(41250), entries: [websiteLine.entries[0]] },
    ]);
    expect(after.totals).toEqual({
      subtotal: euros(49250),
      vat: [{ category: "S", rate: 2100, base: euros(49250), amount: euros(10343) }],
      total: euros(59593),
    });
    expect(await getInvoice(database, actor, draft.id)).toEqual(after);
    await changeTimeEntry(database, actor, entries[1]!.id, {
      projectId: websiteLine.project.id,
      date: "2026-12-03",
      duration: "2:30",
    });
    const next = await createDraftInvoice(database, actor, { clientId: draft.client.id, from: "2026-12-01", to: "2026-12-31" });
    expect(timeLinesOf(next).map((line) => [line.description, line.minutes])).toEqual([["Website", 150]]);
  });

  it("recalculates an unchanged line from the rounded durations of the entries left on it", async () => {
    const actor = await signUp();
    await changeInvoiceRounding(database, actor, { stepMinutes: 15, direction: "up" });
    const client = await addClient(database, actor, { name: "Acme", ...address });
    const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: euros(10000) });
    const first = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-02", duration: "0:07" });
    await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "0:20" });
    const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" });

    const after = await takeTimeEntryOffDraft(database, actor, draft.id, first.id);

    expect(timeLinesOf(after).map(({ minutes, amount }) => ({ minutes, amount }))).toEqual([
      { minutes: 30, amount: euros(5000) },
    ]);
  });

  it("keeps the values of a changed line, also when its last entry is taken off", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine, entries } = await draftWithTwoLines(actor);
    const changed = await changeDraftInvoiceLine(database, actor, draft.id, websiteLine.id, { description: "Website redesign" });
    const changedLine = changed.lines[1]!;

    await takeTimeEntryOffDraft(database, actor, draft.id, entries[0]!.id);
    const after = await takeTimeEntryOffDraft(database, actor, draft.id, entries[1]!.id);

    expect(after.lines).toEqual([appLine, { ...changedLine, entries: [] }]);
    expect(after.totals).toEqual(changed.totals);
  });

  it("removes an unchanged line when its last entry is taken off", async () => {
    const actor = await signUp();
    const { draft, websiteLine, entries } = await draftWithTwoLines(actor);

    const after = await takeTimeEntryOffDraft(database, actor, draft.id, entries[2]!.id);

    expect(after.lines).toEqual([websiteLine]);
  });

  it("keeps the last entry of the last line of a draft, which is deleted as a whole instead", async () => {
    const actor = await signUp();
    const { draft, appLine, websiteLine, entries } = await draftWithTwoLines(actor);
    await deleteDraftInvoiceLine(database, actor, draft.id, websiteLine.id);

    await expect(takeTimeEntryOffDraft(database, actor, draft.id, entries[2]!.id)).rejects.toThrow(LastInvoiceLine);
    expect((await getInvoice(database, actor, draft.id)).lines).toEqual([appLine]);
  });

  it("is written to the audit log with the line before and after", async () => {
    const actor = await signUp();
    const { draft, entries, appLine } = await draftWithTwoLines(actor);

    await takeTimeEntryOffDraft(database, actor, draft.id, entries[1]!.id);
    await takeTimeEntryOffDraft(database, actor, draft.id, entries[2]!.id);

    const records = await listAuditRecords(database, actor, draft.id);
    const website = { kind: "time", description: "Website", rate: euros(11000), vatRate: 2100, taxCategory: "S", original: null };
    expect(records.slice(-2)).toEqual([
      {
        action: "invoice.time_entry_taken_off",
        actorUserId: actor.userId,
        occurredAt: expect.any(Date),
        subjectId: draft.id,
        before: {
          timeEntryId: entries[1]!.id,
          line: {
            lineId: draft.lines[1]!.id,
            ...website,
            minutes: 345,
            amount: euros(63250),
            timeEntryIds: [entries[0]!.id, entries[1]!.id],
          },
        },
        after: {
          timeEntryId: entries[1]!.id,
          line: { lineId: draft.lines[1]!.id, ...website, minutes: 225, amount: euros(41250), timeEntryIds: [entries[0]!.id] },
        },
      },
      {
        action: "invoice.time_entry_taken_off",
        actorUserId: actor.userId,
        occurredAt: expect.any(Date),
        subjectId: draft.id,
        before: {
          timeEntryId: entries[2]!.id,
          line: {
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
        },
        after: { timeEntryId: entries[2]!.id, line: null },
      },
    ]);
  });

  it("takes entries off drafts only, and only entries that are on the draft", async () => {
    const actor = await signUp();
    const other = await signUp();
    const { draft, entries } = await draftWithTwoLines(actor);
    const { draft: othersDraft, entries: othersEntries } = await draftWithTwoLines(other);
    const client = await addClient(database, actor, { name: "Globex", ...address });
    const project = await addProject(database, actor, { clientId: client.id, name: "Shop", hourlyRate: euros(9000) });
    const uninvoiced = await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-05", duration: "1:00" });

    await expect(takeTimeEntryOffDraft(database, actor, draft.id, uninvoiced.id)).rejects.toThrow(TimeEntryNotOnInvoice);
    await expect(takeTimeEntryOffDraft(database, actor, draft.id, randomUUID())).rejects.toThrow(TimeEntryNotOnInvoice);
    await expect(takeTimeEntryOffDraft(database, actor, draft.id, othersEntries[0]!.id)).rejects.toThrow(TimeEntryNotOnInvoice);
    await expect(takeTimeEntryOffDraft(database, actor, othersDraft.id, othersEntries[0]!.id)).rejects.toThrow(InvoiceNotFound);

    const finalised = await finaliseInvoice(database, actor, draft.id, async () => new Uint8Array([1]), "2026-12-01");
    await expect(takeTimeEntryOffDraft(database, actor, draft.id, entries[0]!.id)).rejects.toThrow(InvoiceFinalised);
    expect(await getInvoice(database, actor, draft.id)).toEqual({ ...finalised, laterInvoice: null, sends: [], progress: "finalised", paidOn: null });
    expect((await getInvoice(database, other, othersDraft.id)).lines).toEqual(othersDraft.lines);
  });
});
