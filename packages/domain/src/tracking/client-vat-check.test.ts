import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { fakeVatChecker, invalidVat, unavailableVat, validVat } from "../../test/fake-vat-checker";
import { testIdentityOptions } from "../../test/identity";
import { listAuditRecords } from "../audit/list-audit-records";
import { createIdentity } from "../identity/identity";
import { updateWorkspaceSettings } from "../identity/workspace-settings";
import { addClient } from "./add-client";
import { changeClient } from "./change-client";
import { checkClientVat } from "./check-client-vat";
import { ClientNotFound } from "./client-not-found";
import { listClients } from "./list-clients";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const settings = {
  companyName: "Acme Consulting B.V.",
  country: "NL",
  vatNumber: "NL123456789B01",
  defaultVatRate: "21",
  taxName: "VAT",
  paymentTermDays: 14,
};

async function signUp(workspace: Partial<typeof settings> | null = {}) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  if (workspace) await updateWorkspaceSettings(database, actor, { ...settings, ...workspace });
  return actor;
}

const berlin = {
  name: "Berlin GmbH",
  street: "Hauptstrasse 1",
  postalCode: "10115",
  city: "Berlin",
  country: "DE",
  vatNumber: "DE 123.456.789",
};

describe("the VIES check when a client is added", () => {
  it("stores the proof of a valid number and sends the workspace's VAT number as requester", async () => {
    const actor = await signUp();
    const vies = fakeVatChecker(validVat);

    const client = await addClient(database, actor, berlin, vies.checkVat);

    expect(vies.requests).toEqual([
      { countryCode: "DE", vatNumber: "123456789", requester: { countryCode: "NL", vatNumber: "123456789B01" } },
    ]);
    expect(client).toMatchObject({
      vatValid: true,
      vatConsultationNumber: validVat.consultationNumber,
      vatRegisteredName: "ACME GMBH",
      vatRegisteredAddress: "HAUPTSTRASSE 1\n10115 BERLIN",
      vatWarning: null,
    });
    expect(client.vatCheckedAt).toBeInstanceOf(Date);
    expect(await listClients(database, actor)).toContainEqual(expect.objectContaining({ id: client.id, vatValid: true }));
  });

  it("stores an invalid result and warns, but still saves", async () => {
    const actor = await signUp();

    const client = await addClient(database, actor, berlin, fakeVatChecker(invalidVat).checkVat);

    expect(client).toMatchObject({ vatValid: false, vatConsultationNumber: invalidVat.consultationNumber, vatWarning: "vat_invalid" });
    expect(await listClients(database, actor)).toHaveLength(1);
  });

  it.each([
    ["is unavailable", unavailableVat],
    ["throws", new Error("network down")],
  ])("warns and stores nothing when VIES %s, but still saves", async (_, result) => {
    const actor = await signUp();

    const client = await addClient(database, actor, berlin, fakeVatChecker(result).checkVat);

    expect(client).toMatchObject({
      name: "Berlin GmbH",
      vatValid: null,
      vatCheckedAt: null,
      vatConsultationNumber: null,
      vatWarning: "vat_unavailable",
    });
    expect((await listAuditRecords(database, actor, client.id)).map(({ action }) => action)).toEqual(["client.added"]);
  });

  it("writes an audit record for a stored result", async () => {
    const actor = await signUp();

    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);

    expect(await listAuditRecords(database, actor, client.id)).toEqual([
      expect.objectContaining({ action: "client.added" }),
      expect.objectContaining({
        action: "client.vat_checked",
        actorUserId: actor.userId,
        before: null,
        after: expect.objectContaining({ valid: true, consultationNumber: validVat.consultationNumber, name: "ACME GMBH" }),
      }),
    ]);
  });

  it("sends the Greek country code EL to VIES", async () => {
    const actor = await signUp();
    const vies = fakeVatChecker(validVat);

    await addClient(database, actor, { ...berlin, country: "GR", vatNumber: "EL123456789" }, vies.checkVat);

    expect(vies.requests[0]).toMatchObject({ countryCode: "EL", vatNumber: "123456789" });
  });

  it("checks without a requester when the workspace has no VAT number", async () => {
    const actor = await signUp({ vatNumber: "" });
    const vies = fakeVatChecker(validVat);

    await addClient(database, actor, berlin, vies.checkVat);

    expect(vies.requests[0]!.requester).toBeNull();
  });

  it.each([
    ["the client has no VAT number", { vatNumber: null }, {}],
    ["the client is in the workspace's country", { country: "NL" }, {}],
    ["the client is outside the EU", { country: "US" }, {}],
    ["the workspace is outside the EU", {}, { country: "GB" }],
  ])("does not check when %s", async (_, client, workspace) => {
    const actor = await signUp(workspace);
    const vies = fakeVatChecker(validVat);

    const added = await addClient(database, actor, { ...berlin, ...client }, vies.checkVat);

    expect(vies.requests).toEqual([]);
    expect(added).toMatchObject({ vatValid: null, vatWarning: null });
  });

  it("does not check when the workspace has no country", async () => {
    const actor = await signUp(null);
    const vies = fakeVatChecker(validVat);

    await addClient(database, actor, berlin, vies.checkVat);

    expect(vies.requests).toEqual([]);
  });
});

describe("the VIES check when a client is changed", () => {
  it("checks again when the VAT number changes and replaces the stored result", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);
    const vies = fakeVatChecker(invalidVat);

    const changed = await changeClient(database, actor, client.id, { ...berlin, vatNumber: "DE999999999" }, vies.checkVat);

    expect(vies.requests).toHaveLength(1);
    expect(changed).toMatchObject({ vatValid: false, vatWarning: "vat_invalid" });
    const checks = (await listAuditRecords(database, actor, client.id)).filter(({ action }) => action === "client.vat_checked");
    expect(checks.map(({ before, after }) => [before && (before as { valid: boolean }).valid, after && (after as { valid: boolean }).valid])).toEqual([
      [null, true],
      [true, null],
      [null, false],
    ]);
  });

  it("checks again when the country changes", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);
    const vies = fakeVatChecker(validVat);

    await changeClient(database, actor, client.id, { ...berlin, country: "AT", vatNumber: "ATU12345678" }, vies.checkVat);

    expect(vies.requests).toEqual([expect.objectContaining({ countryCode: "AT", vatNumber: "U12345678" })]);
  });

  it("does not check when other details change and keeps the stored result", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);
    const vies = fakeVatChecker(invalidVat);

    const changed = await changeClient(database, actor, client.id, { ...berlin, name: "Berlin AG" }, vies.checkVat);

    expect(vies.requests).toEqual([]);
    expect(changed).toMatchObject({ name: "Berlin AG", vatValid: true, vatConsultationNumber: validVat.consultationNumber, vatWarning: null });
  });

  it("drops the old result when the number changes and VIES is unavailable", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);

    const changed = await changeClient(
      database,
      actor,
      client.id,
      { ...berlin, vatNumber: "DE999999999" },
      fakeVatChecker(unavailableVat).checkVat,
    );

    expect(changed).toMatchObject({ vatNumber: "DE999999999", vatValid: null, vatWarning: "vat_unavailable" });
  });

  it("drops the old result when the VAT number is removed", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);

    const changed = await changeClient(database, actor, client.id, { ...berlin, vatNumber: null }, fakeVatChecker(validVat).checkVat);

    expect(changed).toMatchObject({ vatNumber: null, vatValid: null, vatConsultationNumber: null, vatRegisteredName: null });
  });
});

describe("checkClientVat", () => {
  it("checks the client again and stores the new result", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(unavailableVat).checkVat);

    const checked = await checkClientVat(database, actor, client.id, fakeVatChecker(validVat).checkVat);

    expect(checked).toMatchObject({ id: client.id, vatValid: true, vatWarning: null });
  });

  it("keeps the earlier result when VIES is unavailable", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, berlin, fakeVatChecker(validVat).checkVat);

    const checked = await checkClientVat(database, actor, client.id, fakeVatChecker(unavailableVat).checkVat);

    expect(checked).toMatchObject({ vatValid: true, vatConsultationNumber: validVat.consultationNumber, vatWarning: "vat_unavailable" });
  });

  it("does nothing for a client that needs no check", async () => {
    const actor = await signUp();
    const client = await addClient(database, actor, { ...berlin, country: "US" });
    const vies = fakeVatChecker(validVat);

    const checked = await checkClientVat(database, actor, client.id, vies.checkVat);

    expect(vies.requests).toEqual([]);
    expect(checked).toMatchObject({ vatValid: null, vatWarning: null });
  });

  it("does not check a client of another workspace", async () => {
    const theirs = await signUp();
    const secret = await addClient(database, theirs, berlin);
    const ours = await signUp();
    const vies = fakeVatChecker(validVat);

    await expect(checkClientVat(database, ours, secret.id, vies.checkVat)).rejects.toThrow(ClientNotFound);
    await expect(checkClientVat(database, ours, "not-a-uuid", vies.checkVat)).rejects.toThrow(ClientNotFound);
    expect(vies.requests).toEqual([]);
  });
});
