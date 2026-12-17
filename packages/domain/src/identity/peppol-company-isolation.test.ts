import { randomUUID } from "node:crypto";
import { asPeppolCompany, auditRecords, clients, closeDatabase, createDatabase, eq, inWorkspace, members, workspaces } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { addClient } from "../tracking/add-client";
import { createIdentity, type Actor } from "./identity";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let ours: Actor;
let theirs: Actor;
const ourCompany = `c_${randomUUID()}`;
const theirCompany = `c_${randomUUID()}`;

async function signUpConnectedTo(companyId: string) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await inWorkspace(database, actor.workspaceId, (transaction) =>
    transaction
      .update(workspaces)
      .set({ peppolCompanyId: companyId, peppolVerificationStatus: "pending" })
      .where(eq(workspaces.id, actor.workspaceId)),
  );
  await addClient(database, actor, { name: "Antwerpen NV", street: "Meir 1", postalCode: "2000", city: "Antwerpen", country: "BE" });
  return actor;
}

function everythingVisibleAs(companyId: string) {
  return asPeppolCompany(database, companyId, async (transaction) => ({
    workspaces: await transaction.select({ id: workspaces.id }).from(workspaces),
    members: await transaction.select({ workspaceId: members.workspaceId }).from(members),
    clients: await transaction.select({ workspaceId: clients.workspaceId }).from(clients),
    auditRecords: await transaction.select({ workspaceId: auditRecords.workspaceId }).from(auditRecords),
  }));
}

beforeAll(async () => {
  ours = await signUpConnectedTo(ourCompany);
  theirs = await signUpConnectedTo(theirCompany);
});

describe("finding a workspace by its Peppol company", () => {
  it("shows only the workspace row with that company, and no row of another table", async () => {
    expect(await everythingVisibleAs(ourCompany)).toEqual({
      workspaces: [{ id: ours.workspaceId }],
      members: [],
      clients: [],
      auditRecords: [],
    });
    expect((await everythingVisibleAs(theirCompany)).workspaces).toEqual([{ id: theirs.workspaceId }]);
  });

  it("shows nothing for a company no workspace has", async () => {
    expect(await everythingVisibleAs(`c_${randomUUID()}`)).toEqual({ workspaces: [], members: [], clients: [], auditRecords: [] });
  });

  it("shows nothing for an empty company id", async () => {
    expect(await everythingVisibleAs("")).toEqual({ workspaces: [], members: [], clients: [], auditRecords: [] });
  });

  it("cannot change the workspace it can see", async () => {
    const changed = await asPeppolCompany(database, ourCompany, (transaction) =>
      transaction.update(workspaces).set({ companyName: "Taken over" }).returning({ id: workspaces.id }),
    );

    expect(changed).toEqual([]);
  });

  it("gives a company to one workspace only", async () => {
    const taken = inWorkspace(database, theirs.workspaceId, (transaction) =>
      transaction.update(workspaces).set({ peppolCompanyId: ourCompany }).where(eq(workspaces.id, theirs.workspaceId)),
    );

    await expect(taken).rejects.toMatchObject({ cause: { message: expect.stringMatching(/workspaces_peppol_company_id_index/) } });
  });
});
