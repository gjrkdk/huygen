import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, invoices } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity, type Actor } from "../identity/identity";
import { getWorkspaceSettings, updateWorkspaceSettings, type WorkspaceSettingsInput } from "../identity/workspace-settings";
import { InvalidInput } from "../invalid-input";
import { addClient, type NewClient } from "../tracking/add-client";
import { changeClient } from "../tracking/change-client";
import { addProject } from "../tracking/add-project";
import { addTimeEntry } from "../tracking/add-time-entry";
import { createDraftInvoice } from "./create-draft-invoice";
import { creditInvoice } from "./credit-invoice";
import { finaliseInvoice } from "./finalise-invoice";
import { getInvoice } from "./get-invoice";
import { getInvoicePdf } from "./get-invoice-pdf";
import type { RenderInvoicePdf } from "./invoice-document";
import { clientsWithDetails } from "../../test/admin-view";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const studio: WorkspaceSettingsInput = { companyName: "Studio", country: "NL", taxName: "VAT", defaultVatRate: "21", paymentTermDays: 30 };

async function signUp(settings: Partial<WorkspaceSettingsInput> = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await updateWorkspaceSettings(database, actor, { ...studio, ...settings });
  return actor;
}

const berlin: NewClient = { name: "Berlin GmbH", street: "Hauptstrasse 1", postalCode: "10115", city: "Berlin", country: "DE" };

const render: RenderInvoicePdf = async () => new TextEncoder().encode(randomUUID());

async function draftFor(actor: Actor, client: NewClient) {
  const added = await addClient(database, actor, client);
  const website = await addProject(database, actor, { clientId: added.id, name: "Website", hourlyRate: { amount: 10000, currency: "EUR" } });
  await addTimeEntry(database, actor, { projectId: website.id, date: "2026-11-02", duration: "2:00" });
  const draft = await createDraftInvoice(database, actor, { clientId: added.id, from: "2026-11-01", to: "2026-11-30" });
  return { client: added, draft };
}

async function auditRecordsOf(actor: Actor, subjectId: string) {
  return listAuditRecords(database, actor, subjectId);
}

describe("the default language of a workspace", () => {
  it("is English for a new workspace", async () => {
    const actor = await signUp();

    expect((await getWorkspaceSettings(database, actor)).defaultLanguage).toBe("en");
  });

  it("can be changed to Dutch, German or French, and is kept when a change leaves it out", async () => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...studio, defaultLanguage: "de" })).defaultLanguage).toBe("de");
    expect((await updateWorkspaceSettings(database, actor, studio)).defaultLanguage).toBe("de");
    expect((await getWorkspaceSettings(database, actor)).defaultLanguage).toBe("de");
  });

  it("refuses a language Huygen does not write invoices in", async () => {
    const actor = await signUp();

    await expect(updateWorkspaceSettings(database, actor, { ...studio, defaultLanguage: "es" as "en" })).rejects.toThrow(InvalidInput);
  });

  it("writes a change to the audit log", async () => {
    const actor = await signUp();

    await updateWorkspaceSettings(database, actor, { ...studio, defaultLanguage: "nl" });

    expect((await auditRecordsOf(actor, actor.workspaceId)).at(-1)).toMatchObject({
      action: "workspace.settings_changed",
      before: { defaultLanguage: "en" },
      after: { defaultLanguage: "nl" },
    });
  });
});

describe("the language of a client", () => {
  it("is the workspace's default language for a new client", async () => {
    const actor = await signUp({ defaultLanguage: "nl" });

    expect((await addClient(database, actor, berlin)).language).toBe("nl");
  });

  it("is French for a new client of a workspace in France, whatever the default", async () => {
    const actor = await signUp({ country: "FR", defaultLanguage: "de" });

    expect((await addClient(database, actor, berlin)).language).toBe("fr");
  });

  it("is the default language for a new client of a Belgian workspace", async () => {
    const actor = await signUp({ country: "BE", defaultLanguage: "nl" });

    expect((await addClient(database, actor, berlin)).language).toBe("nl");
  });

  it("can be chosen when the client is added, also against the language a French workspace requires", async () => {
    const actor = await signUp({ country: "FR" });

    expect((await addClient(database, actor, { ...berlin, language: "de" })).language).toBe("de");
  });

  it("can be changed, is kept when a change leaves it out, and is shown in the list", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin);

    expect((await changeClient(database, actor, client.id, { ...berlin, language: "de" })).language).toBe("de");
    expect((await changeClient(database, actor, client.id, { ...berlin, city: "Potsdam" })).language).toBe("de");
    expect((await clientsWithDetails(database, actor))[0]!.language).toBe("de");
  });

  it("refuses a language Huygen does not write invoices in", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin);

    await expect(addClient(database, actor, { ...berlin, language: "es" as "en" })).rejects.toThrow(InvalidInput);
    await expect(changeClient(database, actor, client.id, { ...berlin, language: "es" as "en" })).rejects.toThrow(InvalidInput);
  });

  it("writes a change to the audit log", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin);

    await changeClient(database, actor, client.id, { ...berlin, language: "fr" });

    expect((await auditRecordsOf(actor, client.id)).at(-1)).toMatchObject({
      action: "client.changed",
      before: { language: "en" },
      after: { language: "fr" },
    });
  });
});

describe("the language of an invoice", () => {
  it("is its client's language on a new draft", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, { ...berlin, language: "de" });

    expect(draft.language).toBe("de");
    expect((await getInvoice(database, actor, draft.id)).language).toBe("de");
  });

  it("follows a change of the client's language while it is a draft, and is fixed once finalised", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, berlin);

    await changeClient(database, actor, client.id, { ...berlin, language: "de" });
    expect((await getInvoice(database, actor, draft.id)).language).toBe("de");

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    expect(invoice.language).toBe("de");
    const pdf = await getInvoicePdf(database, actor, invoice.id, render);

    await changeClient(database, actor, client.id, { ...berlin, language: "fr" });
    expect((await getInvoice(database, actor, invoice.id)).language).toBe("de");
    expect(await getInvoicePdf(database, actor, invoice.id, render)).toEqual(pdf);
  });

  it("takes its client's language when it is finalised, also when it was stored in another", async () => {
    const actor = await signUp();
    const { draft } = await draftFor(actor, { ...berlin, language: "de" });
    await inWorkspace(database, actor.workspaceId, (transaction) =>
      transaction.update(invoices).set({ language: "en" }).where(eq(invoices.id, draft.id)),
    );

    expect((await finaliseInvoice(database, actor, draft.id, render, "2026-12-01")).language).toBe("de");
  });

  it("leaves the drafts of the client's other languages and of other clients alone", async () => {
    const actor = await signUp();
    const { client } = await draftFor(actor, berlin);
    const { draft: other } = await draftFor(actor, { ...berlin, name: "Paris SARL", language: "fr" });

    await changeClient(database, actor, client.id, { ...berlin, language: "de" });

    expect((await getInvoice(database, actor, other.id)).language).toBe("fr");
  });

  it("records the change of a draft's language in the audit log", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, berlin);

    await changeClient(database, actor, client.id, { ...berlin, language: "nl" });

    expect((await auditRecordsOf(actor, draft.id)).at(-1)).toMatchObject({
      action: "invoice.language_changed",
      before: { language: "en" },
      after: { language: "nl" },
    });
  });

  it("fixes the word for the tax and the legal mention of its language when it is finalised, also on its credit note", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, { ...berlin, vatNumber: "DE123456789" });
    await changeClient(database, actor, client.id, { ...berlin, vatNumber: "DE123456789", language: "fr" });

    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    await changeClient(database, actor, client.id, { ...berlin, vatNumber: "DE123456789", language: "nl" });
    const creditNote = await creditInvoice(database, actor, invoice.id, render, "2026-12-02");

    for (const shown of [await getInvoice(database, actor, invoice.id), await getInvoice(database, actor, creditNote.id)]) {
      expect(shown).toMatchObject({ taxName: "TVA", taxMention: "Autoliquidation" });
    }
  });

  it("is the language of the credited invoice on a credit note", async () => {
    const actor = await signUp();
    const { client, draft } = await draftFor(actor, { ...berlin, language: "de" });
    const invoice = await finaliseInvoice(database, actor, draft.id, render, "2026-12-01");
    await changeClient(database, actor, client.id, { ...berlin, language: "fr" });

    const creditNote = await creditInvoice(database, actor, invoice.id, render, "2026-12-02");

    expect(creditNote.language).toBe("de");
    expect((await getInvoice(database, actor, creditNote.id)).language).toBe("de");
  });
});
