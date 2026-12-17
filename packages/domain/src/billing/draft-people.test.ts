import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { colleagueOf, withoutName } from "../../test/members";
import { timeLinesOf } from "../../test/time-lines";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, Forbidden, type Actor } from "../identity/identity";
import { changeProfile } from "../identity/profile";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "../tracking/add-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { changeDraftInvoice } from "./change-draft-invoice";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { InvoiceFinalised } from "./invoice-errors";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

async function workspaceWithDraft() {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await changeProfile(database, actor, { name: "Christiaan Huygens" });
  const colleague = await withoutName(database, await colleagueOf(database, identity, actor));
  await updateWorkspaceSettings(database, actor, { companyName: "Studio", country: "NL", defaultVatRate: "21", taxName: "VAT", paymentTermDays: 30 });
  const client = await addClient(database, actor, { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = await addProject(database, actor, { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: project.id, date: "2026-11-03", duration: "1:30", note: "Kick-off" });
  await addTimeEntry(database, colleague, { projectId: project.id, date: "2026-11-04", duration: "1:00", note: "Design" });
  const draft = await createDraftInvoice(database, actor, { clientId: client.id, from: "2026-11-01", to: "2026-11-30" }, "2026-12-10");
  return { actor, colleague, draft };
}

function finalise(actor: Actor, invoiceId: string) {
  return finaliseInvoice(database, actor, invoiceId, async () => new TextEncoder().encode(randomUUID()), "2026-12-10");
}

describe("who did the work on a draft", () => {
  it("is not shown by default, while each entry knows its person: their name, or their email address without one", async () => {
    const { actor, colleague, draft } = await workspaceWithDraft();

    const invoice = await getInvoice(database, actor, draft.id, "2026-12-10");

    expect(invoice.includesPeople).toBe(false);
    expect(timeLinesOf(invoice)[0]!.entries.map(({ note, person }) => ({ note, person }))).toEqual([
      { note: "Kick-off", person: "Christiaan Huygens" },
      { note: "Design", person: colleague.email },
    ]);
  });

  it("is shown when the admin chooses so, and hidden again, with each change in the audit log", async () => {
    const { actor, draft } = await workspaceWithDraft();

    const shown = await changeDraftInvoice(database, actor, draft.id, { includesPeople: true }, "2026-12-10");
    expect(shown.includesPeople).toBe(true);
    expect((await getInvoice(database, actor, draft.id, "2026-12-10")).includesPeople).toBe(true);

    await changeDraftInvoice(database, actor, draft.id, { includesPeople: false }, "2026-12-10");
    expect((await getInvoice(database, actor, draft.id, "2026-12-10")).includesPeople).toBe(false);

    const changes = (await listAuditRecords(database, actor, draft.id)).filter((record) => record.action === "invoice.draft_changed");
    expect(changes.map(({ before, after }) => [before, after])).toEqual(
      expect.arrayContaining([
        [
          expect.objectContaining({ includesPeople: false }),
          expect.objectContaining({ includesPeople: true }),
        ],
        [
          expect.objectContaining({ includesPeople: true }),
          expect.objectContaining({ includesPeople: false }),
        ],
      ]),
    );
  });

  it("is fixed by finalising: the invoice keeps the choice and refuses a change", async () => {
    const { actor, draft } = await workspaceWithDraft();
    await changeDraftInvoice(database, actor, draft.id, { includesPeople: true }, "2026-12-10");

    const finalised = await finalise(actor, draft.id);

    expect(finalised.includesPeople).toBe(true);
    await expect(changeDraftInvoice(database, actor, draft.id, { includesPeople: false }, "2026-12-10")).rejects.toThrow(InvoiceFinalised);
    expect((await getInvoice(database, actor, draft.id, "2026-12-10")).includesPeople).toBe(true);
  });

  it("keeps the person of each entry on a credited invoice", async () => {
    const { actor, colleague, draft } = await workspaceWithDraft();
    await finalise(actor, draft.id);

    await creditInvoice(database, actor, draft.id, async () => new TextEncoder().encode(randomUUID()), "2026-12-10");

    const credited = await getInvoice(database, actor, draft.id, "2026-12-10");
    expect(credited.status).toBe("credited");
    expect(timeLinesOf(credited)[0]!.entries.map(({ person }) => person)).toEqual(["Christiaan Huygens", colleague.email]);
  });

  it("is not something a member may choose", async () => {
    const { colleague, draft } = await workspaceWithDraft();

    await expect(changeDraftInvoice(database, colleague, draft.id, { includesPeople: true }, "2026-12-10")).rejects.toThrow(Forbidden);
  });
});
