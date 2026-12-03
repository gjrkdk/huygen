import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createIdentity, EmailTaken, InvalidCredentials, Unauthenticated } from "./identity";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, { secret: "a-test-secret-that-is-long-enough-for-better-auth" });
afterAll(() => closeDatabase(database));

const password = "correct horse battery";

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function sessionHeaders(sessionCookies: string[]) {
  return new Headers({ cookie: sessionCookies.map((cookie) => cookie.split(";")[0]).join("; ") });
}

describe("signUp", () => {
  it("creates a user and a workspace with that user as its owner", async () => {
    const email = uniqueEmail();

    const { sessionCookies } = await identity.signUp({ email, password });
    const actor = await identity.authenticate(sessionHeaders(sessionCookies));

    expect(actor).toEqual({
      userId: expect.any(String),
      email,
      workspaceId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      role: "owner",
    });
  });

  it("refuses an email address that already has an account", async () => {
    const email = uniqueEmail();
    await identity.signUp({ email, password });

    await expect(identity.signUp({ email, password: "another password" })).rejects.toThrow(EmailTaken);
  });
});

describe("signIn", () => {
  it("opens a session in the workspace made at sign-up", async () => {
    const email = uniqueEmail();
    const { actor: signedUp } = await identity.signUp({ email, password });

    const { sessionCookies } = await identity.signIn({ email, password });

    expect(await identity.authenticate(sessionHeaders(sessionCookies))).toEqual(signedUp);
  });

  it("refuses a wrong password", async () => {
    const email = uniqueEmail();
    await identity.signUp({ email, password });

    await expect(identity.signIn({ email, password: "wrong password" })).rejects.toThrow(InvalidCredentials);
  });
});

describe("signOut", () => {
  it("ends the session", async () => {
    const { sessionCookies } = await identity.signUp({ email: uniqueEmail(), password });
    const headers = sessionHeaders(sessionCookies);

    await identity.signOut(headers);

    await expect(identity.authenticate(headers)).rejects.toThrow(Unauthenticated);
  });
});

describe("authenticate", () => {
  it("refuses a visitor without a session", async () => {
    await expect(identity.authenticate(new Headers())).rejects.toThrow(Unauthenticated);
  });

  it("refuses a forged session cookie", async () => {
    await expect(identity.authenticate(new Headers({ cookie: "better-auth.session_token=forged.value" }))).rejects.toThrow(
      Unauthenticated,
    );
  });

  it("lets an owner do what requires an owner", async () => {
    const { sessionCookies } = await identity.signUp({ email: uniqueEmail(), password });

    expect(await identity.authenticate(sessionHeaders(sessionCookies), "owner")).toMatchObject({ role: "owner" });
  });
});
