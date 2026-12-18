import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../test/identity";
import { invalidFieldsOf } from "../../test/invalid-input";
import { createIdentity } from "./identity";
import { changeProfile, getProfile } from "./profile";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

async function signedUp() {
  const email = `${randomUUID()}@example.com`;
  return (await identity.signUp({ name: "Ada Lovelace", email, password: "correct horse battery" })).actor;
}

describe("changeProfile", () => {
  it("changes the name of the signed in user", async () => {
    const actor = await signedUp();

    expect(await changeProfile(database, actor, { name: "  Ada King " })).toEqual({ name: "Ada King", email: actor.email, agreedToTermsAt: null });
    expect(await getProfile(database, actor)).toEqual({ name: "Ada King", email: actor.email, agreedToTermsAt: null });
  });

  it("leaves other users alone", async () => {
    const actor = await signedUp();
    const other = await signedUp();

    await changeProfile(database, actor, { name: "Ada King" });

    expect(await getProfile(database, other)).toEqual({ name: "Ada Lovelace", email: other.email, agreedToTermsAt: null });
  });

  it("asks for a name", async () => {
    const actor = await signedUp();

    expect(await invalidFieldsOf(changeProfile(database, actor, { name: " " }))).toEqual({ name: "Enter your name." });
    expect(await invalidFieldsOf(changeProfile(database, actor, { name: "a".repeat(101) }))).toEqual({
      name: "Keep your name to 100 characters.",
    });
  });
});
