import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, enterInvitation, inWorkspace, invitations, members, oauthClients, sql, workspaces } from "@huygen/db";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { addClient } from "../tracking/add-client";
import { listClients } from "../tracking/list-clients";
import { accessOfAppToken, connectApp, listConnectedApps } from "./connected-apps";
import { createIdentity, type Actor } from "./identity";
import { inviteColleague } from "./invitations";
import { hashOfToken } from "./token";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

let ours: Actor;
let theirs: Actor;

beforeAll(async () => {
  ours = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
  theirs = (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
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

  it("shows the holder of an invitation link that invitation only, and nothing else of its workspace", async () => {
    const transport = fakeEmailTransport();
    const sending = { transport, appUrl: "https://huygen.example" };
    const mine = await inviteColleague(database, ours, { email: `${randomUUID()}@example.com`, role: "member" }, sending);
    await inviteColleague(database, ours, { email: `${randomUUID()}@example.com`, role: "member" }, sending);
    await inviteColleague(database, theirs, { email: `${randomUUID()}@example.com`, role: "member" }, sending);
    const token = transport.sentEmails()[0]!.text.match(/invitations\/([\w-]+)/)![1]!;

    const visible = await database.transaction(async (transaction) => {
      await enterInvitation(transaction, hashOfToken(token));
      return {
        invitations: await transaction.select({ id: invitations.id }).from(invitations),
        changed: await transaction.update(invitations).set({ role: "admin" }).returning(),
        workspaces: await transaction.select().from(workspaces),
        members: await transaction.select().from(members),
      };
    });

    expect(visible).toEqual({ invitations: [{ id: mine.id }], changed: [], workspaces: [], members: [] });
  });
});

describe("a user in two workspaces", () => {
  const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };

  async function inTwoWorkspaces() {
    const email = `${randomUUID()}@example.com`;
    const signedUp = await identity.signUp({ name: "Ada Lovelace", email, password: "correct horse battery" });
    const transport = fakeEmailTransport();
    await inviteColleague(database, theirs, { email, role: "member" }, { transport, appUrl: "https://huygen.example" });
    const token = transport.sentEmails()[0]!.text.match(/invitations\/([\w-]+)/)![1]!;
    const headers = sessionHeaders(signedUp.sessionCookies);
    const inTheirs = await identity.acceptInvitation(headers, token);
    return { inOwn: signedUp.actor, inTheirs, headers };
  }

  it("sees in each workspace only that workspace's clients and members", async () => {
    const { inOwn, inTheirs } = await inTwoWorkspaces();
    await addClient(database, inOwn, { ...acme, name: "Client of own" });
    await addClient(database, theirs, { ...acme, name: "Client of theirs" });

    expect((await listClients(database, inOwn)).map(({ name }) => name)).toEqual(["Client of own"]);
    expect((await listClients(database, inTheirs)).map(({ name }) => name)).toContain("Client of theirs");
    expect((await listClients(database, inTheirs)).map(({ name }) => name)).not.toContain("Client of own");
    const visibleMembers = await inWorkspace(database, inOwn.workspaceId, (transaction) =>
      transaction.select({ workspaceId: members.workspaceId }).from(members),
    );
    expect(visibleMembers).toEqual([{ workspaceId: inOwn.workspaceId }]);
  });

  it("keeps a connected app to the one workspace it was allowed for", async () => {
    const { inOwn, inTheirs } = await inTwoWorkspaces();
    const clientId = `app-${randomUUID()}`;
    await database.insert(oauthClients).values({ id: randomUUID(), clientId, name: "Test Agent", redirectUris: [] });
    await connectApp(database, inTheirs, clientId, "full");
    const issuedAt = Math.floor(Date.now() / 1000) + 1;

    expect(await accessOfAppToken(database, { ...inTheirs, clientId, issuedAt })).toEqual({ access: "full", app: "Test Agent" });
    expect(await accessOfAppToken(database, { ...inOwn, clientId, issuedAt })).toBeUndefined();
    expect(await listConnectedApps(database, inOwn)).toEqual([]);
    expect((await listConnectedApps(database, inTheirs)).map(({ name }) => name)).toEqual(["Test Agent"]);
  });
});
