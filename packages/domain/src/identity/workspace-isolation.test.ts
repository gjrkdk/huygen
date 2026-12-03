import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, inWorkspace, members, sql, workspaces } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { createIdentity, type Actor } from "./identity";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let ours: Actor;
let theirs: Actor;

beforeAll(async () => {
  ours = (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
  theirs = (await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
});

describe("the database keeps workspaces apart", () => {
  it("returns only the current workspace's rows to a query without a workspace filter", async () => {
    const visible = await inWorkspace(database, ours.workspaceId, async (transaction) => ({
      workspaces: await transaction.select({ id: workspaces.id }).from(workspaces),
      members: await transaction.select({ workspaceId: members.workspaceId }).from(members),
    }));

    expect(visible).toEqual({ workspaces: [{ id: ours.workspaceId }], members: [{ workspaceId: ours.workspaceId }] });
  });

  it("returns nothing when no workspace is set", async () => {
    expect(await database.select().from(workspaces)).toEqual([]);
    expect(await database.select().from(members)).toEqual([]);
  });

  it("refuses to write a row into another workspace", async () => {
    const writing = inWorkspace(database, ours.workspaceId, (transaction) =>
      transaction.insert(members).values({ workspaceId: theirs.workspaceId, userId: ours.userId, role: "member" }),
    );

    await expect(writing).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
  });

  it("cannot change or delete another workspace's rows", async () => {
    const touched = await inWorkspace(database, ours.workspaceId, async (transaction) => ({
      updated: await transaction.update(members).set({ role: "member" }).returning(),
      deleted: await transaction.delete(workspaces).where(sql`${workspaces.id} = ${theirs.workspaceId}`).returning(),
    }));

    expect(touched.updated.map((row) => row.workspaceId)).toEqual([ours.workspaceId]);
    expect(touched.deleted).toEqual([]);
  });

  it("connects as a role that neither owns the tables nor bypasses row-level security", async () => {
    const [role] = await database.execute<{ name: string; superuser: boolean; bypassesRls: boolean }>(sql`
      select current_user as name, rolsuper as superuser, rolbypassrls as "bypassesRls"
      from pg_roles where rolname = current_user`);
    const owned = await database.execute(sql`
      select relname from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' and pg_get_userbyid(relowner) = current_user`);

    expect(role).toEqual({ name: "huygen_app", superuser: false, bypassesRls: false });
    expect(owned).toEqual([]);
  });

  it("forces row-level security on every table that holds workspace data", async () => {
    const unprotected = await database.execute(sql`
      select c.relname as table
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and (c.relname = 'workspaces' or exists (
          select from pg_attribute a where a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped))
        and not (c.relrowsecurity and c.relforcerowsecurity
          and exists (select from pg_policy p where p.polrelid = c.oid and p.polname = 'workspace_isolation'))`);

    expect(unprotected).toEqual([]);
  });
});
