import { randomUUID } from "node:crypto";
import { eq, inWorkspace, members, users, type Database, type Role } from "@huygen/db";
import type { Actor, Identity } from "../src/identity/identity";

export async function colleagueOf(database: Database, identity: Identity, workspaceOwner: Actor, role: Role = "member"): Promise<Actor> {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" });
  await inWorkspace(database, actor.workspaceId, (transaction) => transaction.delete(members).where(eq(members.userId, actor.userId)));
  await inWorkspace(database, workspaceOwner.workspaceId, (transaction) =>
    transaction.insert(members).values({ workspaceId: workspaceOwner.workspaceId, userId: actor.userId, role }),
  );
  return { ...actor, workspaceId: workspaceOwner.workspaceId, role };
}

export async function withoutName(database: Database, actor: Actor): Promise<Actor> {
  await database.update(users).set({ name: "" }).where(eq(users.id, actor.userId));
  return actor;
}
