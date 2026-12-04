import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, eq, inWorkspace, workspaces } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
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
  return (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

const acme: WorkspaceSettingsInput = {
  companyName: "Acme Consulting B.V.",
  street: "Keizersgracht 1",
  postalCode: "1015 CJ",
  city: "Amsterdam",
  country: "NL",
  vatNumber: "NL123456789B01",
  defaultVatRate: "21",
};

describe("getWorkspaceSettings", () => {
  it("gives a new workspace no company details and a default VAT rate of 21%", async () => {
    const actor = await signUp();

    expect(await getWorkspaceSettings(database, actor)).toEqual({
      companyName: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      vatNumber: null,
      defaultVatRate: "21",
    });
  });
});

describe("updateWorkspaceSettings", () => {
  it("saves the company details and the default VAT rate", async () => {
    const actor = await signUp();

    const saved = await updateWorkspaceSettings(database, actor, { ...acme, defaultVatRate: "9.5" });

    expect(saved).toEqual({ ...acme, defaultVatRate: "9.5" });
    expect(await getWorkspaceSettings(database, actor)).toEqual(saved);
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

  it("takes a country code in any case and keeps it in capitals", async () => {
    const actor = await signUp();

    expect((await updateWorkspaceSettings(database, actor, { ...acme, country: " nl " })).country).toBe("NL");
  });

  it.each([
    ["an empty company name", { companyName: "  " }, "companyName"],
    ["an unknown country code", { country: "XX" }, "country"],
    ["a VAT rate below 0", { defaultVatRate: "-1" }, "defaultVatRate"],
    ["a VAT rate above 100", { defaultVatRate: "100.01" }, "defaultVatRate"],
    ["a VAT rate with three decimals", { defaultVatRate: "21.125" }, "defaultVatRate"],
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
