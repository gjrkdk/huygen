import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, workspaces } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { InvalidInput } from "../invalid-input";
import { Forbidden, createIdentity, type Actor } from "./identity";
import {
  getWorkspaceSettings,
  updateWorkspaceSettings,
  type WorkspaceSettingsInput,
} from "./workspace-settings";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

async function signUp() {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

const acme: WorkspaceSettingsInput = {
  companyName: "Acme Consulting B.V.",
  street: "Keizersgracht 1",
  postalCode: "1015 CJ",
  city: "Amsterdam",
  country: "NL",
  vatNumber: "NL123456789B01",
  defaultVatRate: "21",
  taxName: "BTW",
  legalName: "Acme Consulting B.V.",
  companyRegistrationNumber: "12345678",
  iban: "NL91ABNA0417164300",
  bic: "ABNANL2A",
  paymentTermDays: 14,
  fixedPeppolIdentifier: null,
  contactName: "Ada Jansen",
  contactPhone: "+31 20 123 4567",
  contactEmail: "billing@acme.example",
};

const acmeKvk = { scheme: "0106", value: "12345678" };

describe("getWorkspaceSettings", () => {
  it("gives a new workspace no company details, a default tax rate of 21% and the tax name VAT", async () => {
    const actor = await signUp();

    expect(await getWorkspaceSettings(database, actor)).toEqual({
      companyName: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      vatNumber: null,
      defaultVatRate: "21",
      taxName: "VAT",
      legalName: null,
      companyRegistrationNumber: null,
      iban: null,
      bic: null,
      paymentTermDays: 30,
      fixedPeppolIdentifier: null,
      derivedPeppolIdentifier: null,
      peppolIdentifier: null,
      contactName: null,
      contactPhone: null,
      contactEmail: null,
      defaultLanguage: "en",
      defaultCurrency: "EUR",
      invoiceEmailAddress: actor.email,
    });
  });
});

describe("invoice email address", () => {
  it("starts as the owner's login address", async () => {
    const actor = await signUp();

    expect((await getWorkspaceSettings(database, actor)).invoiceEmailAddress).toBe(actor.email);
  });

  it("changes, and writes the change to the audit log", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, invoiceEmailAddress: " invoices@acme.example " });

    expect(saved.invoiceEmailAddress).toBe("invoices@acme.example");
    expect(await getWorkspaceSettings(database, actor)).toEqual(saved);
    expect(await listAuditRecords(database, actor, actor.workspaceId)).toEqual([
      expect.objectContaining({
        action: "workspace.settings_changed",
        before: expect.objectContaining({ invoiceEmailAddress: actor.email }),
        after: expect.objectContaining({ invoiceEmailAddress: "invoices@acme.example" }),
      }),
    ]);
  });

  it("stays when the settings leave it out", async () => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, acme)).invoiceEmailAddress).toBe(actor.email);
  });

  it.each(["", " ", "invoices", "invoices@acme"])("refuses %j", async (invoiceEmailAddress) => {
    const actor = await signUp();

    const refused = await updateWorkspaceSettings(database, actor, { ...acme, invoiceEmailAddress }).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(InvalidInput);
    expect((refused as InvalidInput).fields).toEqual({ invoiceEmailAddress: "Enter an email address, such as billing@example.com." });
  });
});

describe("updateWorkspaceSettings", () => {
  it("saves the company details and the default VAT rate", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, defaultVatRate: "9.5" });

    expect(saved).toEqual({
      ...acme,
      defaultVatRate: "9.5",
      derivedPeppolIdentifier: acmeKvk,
      peppolIdentifier: acmeKvk,
      defaultLanguage: "en",
      defaultCurrency: "EUR",
      invoiceEmailAddress: actor.email,
    });
    expect(await getWorkspaceSettings(database, actor)).toEqual(saved);
  });

  it("keeps the tax name without surrounding spaces", async () => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...acme, taxName: " Sales tax " })).taxName).toBe("Sales tax");
  });

  it("writes the tax name before and after a change to the audit log", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, acme);

    await updateWorkspaceSettings(database, actor, { ...acme, taxName: "GST" });

    const records = await listAuditRecords(database, actor, actor.workspaceId);
    expect(records[1]).toMatchObject({
      action: "workspace.settings_changed",
      before: { taxName: "BTW" },
      after: { taxName: "GST" },
    });
  });

  it("keeps a VAT rate with two decimals exactly", async () => {
    const actor = await signUp();

    await updateWorkspaceSettings(database, actor, { ...acme, defaultVatRate: "10.25" });

    expect((await getWorkspaceSettings(database, actor)).defaultVatRate).toBe("10.25");
  });

  it.each(["0", "100"])("accepts a VAT rate of %s%%", async (defaultVatRate) => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...acme, defaultVatRate })).defaultVatRate).toBe(defaultVatRate);
  });

  it("stores blank optional details as absent", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, street: " ", vatNumber: "" });

    expect(saved).toMatchObject({ street: null, vatNumber: null });
  });

  it("stores blank invoice details as absent", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, {
      ...acme,
      legalName: " ",
      companyRegistrationNumber: "",
      iban: "  ",
      bic: null,
    });

    expect(saved).toMatchObject({ legalName: null, companyRegistrationNumber: null, iban: null, bic: null });
  });

  it("keeps an IBAN and a BIC without spaces and in capitals", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, iban: " nl91 abna 0417 1643 00 ", bic: "abnanl2a " });

    expect(saved).toMatchObject({ iban: "NL91ABNA0417164300", bic: "ABNANL2A" });
  });

  it.each(["BE68539007547034", "DE89370400440532013000", "GB82WEST12345698765432"])(
    "accepts the valid IBAN %s",
    async (iban) => {
      const actor = await signUp();

      expect((await updateWorkspaceSettings(database, actor, { ...acme, iban })).iban).toBe(iban);
    },
  );

  it.each([0, 365])("accepts a payment term of %i days", async (paymentTermDays) => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...acme, paymentTermDays })).paymentTermDays).toBe(paymentTermDays);
  });

  it("writes the settings before and after a change to the audit log", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, acme);

    await updateWorkspaceSettings(database, actor, { ...acme, iban: "BE68539007547034", paymentTermDays: 30 });

    const records = await listAuditRecords(database, actor, actor.workspaceId);
    expect(records.map(({ action }) => action)).toEqual(["workspace.settings_changed", "workspace.settings_changed"]);
    expect(records[1]).toMatchObject({
      actorUserId: actor.userId,
      before: { ...acme },
      after: { ...acme, iban: "BE68539007547034", paymentTermDays: 30 },
    });
    expect(records[0]).toMatchObject({ before: { companyName: null, paymentTermDays: 30 }, after: { ...acme } });
  });

  it("derives the Peppol identifier from the country and the VAT or registration number", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, {
      ...acme,
      country: "BE",
      vatNumber: "BE0123.456.789",
      companyRegistrationNumber: null,
    });

    expect(saved).toMatchObject({
      fixedPeppolIdentifier: null,
      derivedPeppolIdentifier: { scheme: "0208", value: "0123456789" },
      peppolIdentifier: { scheme: "0208", value: "0123456789" },
    });
  });

  it("uses a Peppol identifier the user set instead of the derived one", async () => {
    const actor = await signUp();
    const fixed = { scheme: "9944", value: "NL123456789B01" };

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, fixedPeppolIdentifier: { scheme: " 9944 ", value: " NL123456789B01 " } });

    expect(saved).toMatchObject({ fixedPeppolIdentifier: fixed, derivedPeppolIdentifier: acmeKvk, peppolIdentifier: fixed });
    expect(await getWorkspaceSettings(database, actor)).toMatchObject({ peppolIdentifier: fixed });
  });

  it("clears a derived Peppol identifier with the numbers but keeps one the user set", async () => {
    const actor = await signUp();
    const fixed = { scheme: "0088", value: "5790000435975" };
    const withoutNumbers = { ...acme, vatNumber: null, companyRegistrationNumber: null };

    expect((await updateWorkspaceSettings(database, actor, withoutNumbers)).peppolIdentifier).toBeNull();
    expect(
      (await updateWorkspaceSettings(database, actor, { ...withoutNumbers, fixedPeppolIdentifier: fixed })).peppolIdentifier,
    ).toEqual(fixed);
  });

  it("writes a change of the Peppol identifier and the contact to the audit log", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, acme);
    const fixed = { scheme: "9944", value: "NL123456789B01" };

    await updateWorkspaceSettings(database, actor, { ...acme, fixedPeppolIdentifier: fixed, contactEmail: "ada@acme.example" });

    const records = await listAuditRecords(database, actor, actor.workspaceId);
    expect(records[1]).toMatchObject({
      action: "workspace.settings_changed",
      before: { peppolIdentifier: acmeKvk, contactEmail: "billing@acme.example" },
      after: { fixedPeppolIdentifier: fixed, peppolIdentifier: fixed, contactEmail: "ada@acme.example" },
    });
  });

  it("derives the Peppol identifier again when the numbers change", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, acme);

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, companyRegistrationNumber: null });

    expect(saved.peppolIdentifier).toEqual({ scheme: "9944", value: "NL123456789B01" });
  });

  it("stores blank seller contact details as absent", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, contactName: " ", contactPhone: "", contactEmail: undefined });

    expect(saved).toMatchObject({ contactName: null, contactPhone: null, contactEmail: null });
  });

  it("takes a country code in any case and keeps it in capitals", async () => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...acme, country: " nl " })).country).toBe("NL");
  });

  it("clears the country when it is left empty", async () => {
    const actor = await signUp();
    await updateWorkspaceSettings(database, actor, acme);

    expect((await updateWorkspaceSettings(database, actor, { ...acme, country: "  " })).country).toBeNull();
    expect((await getWorkspaceSettings(database, actor)).country).toBeNull();
    expect((await updateWorkspaceSettings(database, actor, { ...acme, country: null })).country).toBeNull();
  });

  it.each([
    ["an empty company name", { companyName: "  " }, "companyName"],
    ["an unknown country code", { country: "XX" }, "country"],
    ["an empty tax name", { taxName: " " }, "taxName"],
    ["a tax name over 30 characters", { taxName: "T".repeat(31) }, "taxName"],
    ["a VAT rate below 0", { defaultVatRate: "-1" }, "defaultVatRate"],
    ["a VAT rate above 100", { defaultVatRate: "100.01" }, "defaultVatRate"],
    ["a VAT rate with three decimals", { defaultVatRate: "21.125" }, "defaultVatRate"],
    ["an IBAN with a wrong checksum", { iban: "NL92ABNA0417164300" }, "iban"],
    ["an IBAN of the wrong length", { iban: "NL91ABNA041716430" }, "iban"],
    ["an IBAN with other characters", { iban: "NL91-ABNA-0417-1643-00" }, "iban"],
    ["an IBAN without a country", { iban: "9100ABNA0417164300" }, "iban"],
    ["a negative payment term", { paymentTermDays: -1 }, "paymentTermDays"],
    ["a payment term over a year", { paymentTermDays: 366 }, "paymentTermDays"],
    ["a payment term in part days", { paymentTermDays: 1.5 }, "paymentTermDays"],
    ["a Peppol scheme that is not four digits", { fixedPeppolIdentifier: { scheme: "NL", value: "12345678" } }, "fixedPeppolIdentifier"],
    ["a Peppol identifier without a value", { fixedPeppolIdentifier: { scheme: "0106", value: " " } }, "fixedPeppolIdentifier"],
    ["a contact e-mail without an @", { contactEmail: "billing.acme.example" }, "contactEmail"],
  ])("refuses %s with a message for that field and saves nothing", async (_, change, field) => {
    const actor = await signUp();

    const saving = updateWorkspaceSettings(database, actor, { ...acme, ...change });

    await expect(saving).rejects.toThrow(InvalidInput);
    await expect(saving).rejects.toMatchObject({ fields: { [field]: expect.any(String) } });
    expect(Object.keys(((await saving.catch((error: unknown) => error)) as InvalidInput).fields)).toEqual([field]);
    expect((await getWorkspaceSettings(database, actor)).companyName).toBeNull();
  });

  it("refuses a member, who may not change the workspace", async () => {
    const owner = await signUp();
    const member: Actor = { ...owner, role: "member" };

    await expect(updateWorkspaceSettings(database, member, acme)).rejects.toThrow(Forbidden);
    expect((await getWorkspaceSettings(database, owner)).companyName).toBeNull();
  });

  it("leaves another workspace's settings untouched and unseen", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    await updateWorkspaceSettings(database, theirs, { ...acme, companyName: "Theirs Ltd" });

    await updateWorkspaceSettings(database, ours, acme);

    expect((await getWorkspaceSettings(database, ours)).companyName).toBe(acme.companyName);
    expect((await getWorkspaceSettings(database, theirs)).companyName).toBe("Theirs Ltd");
  });

  it("cannot read another workspace's settings even when a query asks for them", async () => {
    const ours = await signUp();
    const theirs = await signUp();
    await updateWorkspaceSettings(database, theirs, acme);

    const seen = await inWorkspace(database, ours.workspaceId, (transaction) =>
      transaction.select({ companyName: workspaces.companyName }).from(workspaces).where(eq(workspaces.id, theirs.workspaceId)),
    );

    expect(seen).toEqual([]);
  });
});
