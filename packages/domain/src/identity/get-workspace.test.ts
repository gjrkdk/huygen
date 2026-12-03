import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { getWorkspace } from "./get-workspace";
import { createIdentity } from "./identity";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, { secret: "a-test-secret-that-is-long-enough-for-better-auth" });
afterAll(() => closeDatabase(database));

describe("getWorkspace", () => {
  it("returns the acting user's workspace", async () => {
    const before = Date.now();
    const { actor } = await identity.signUp({ email: `${randomUUID()}@example.com`, password: "correct horse battery" });

    const workspace = await getWorkspace(database, actor);

    expect(workspace.id).toBe(actor.workspaceId);
    expect(workspace.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });
});
