import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { getWorkspace } from "./get-workspace";
import { createIdentity, type Actor } from "./identity";
import { updateWorkspaceSettings } from "./workspace-settings";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

describe("getWorkspace", () => {
  it("returns the acting user's workspace", async () => {
    const before = Date.now();
    const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    const workspace = await getWorkspace(database, actor);

    expect(workspace.id).toBe(actor.workspaceId);
    expect(workspace.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it("gives a member the workspace's name and country, which they need outside the settings", async () => {
    const { actor: owner } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
    await updateWorkspaceSettings(database, owner, {
      companyName: "Acme Studio",
      country: "NL",
      defaultVatRate: "21",
      taxName: "BTW",
      paymentTermDays: 30,
    });
    const member: Actor = { ...owner, role: "member" };

    const workspace = await getWorkspace(database, member);

    expect(workspace).toMatchObject({ companyName: "Acme Studio", country: "NL" });
  });
});
