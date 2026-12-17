import { randomUUID } from "node:crypto";
import { closeDatabase, createDatabase, type Database } from "@huygen/db";
import type { RunningPostgres } from "@huygen/db/postgres";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionHeaders, testIdentityOptions } from "../../test/identity";
import { startEmptyDatabase } from "../../test/temporary-database";
import { fakeEmailTransport } from "../billing/fake-email-transport";
import { updateWorkspaceSettings } from "./workspace-settings";
import type { SignUpPolicy } from "./sign-up-policy";
import { createIdentity, SignUpClosed } from "./identity";
import { inviteColleague } from "./invitations";

const password = "correct horse battery";
const transport = fakeEmailTransport({ sendingAddress: "invitations@huygen.example" });

let postgres: RunningPostgres;
let database: Database;

beforeEach(async () => {
  postgres = await startEmptyDatabase();
  database = createDatabase(postgres.url);
}, 60_000);

afterEach(async () => {
  await closeDatabase(database);
  await postgres.stop();
});

function uniqueEmail() {
  return `${randomUUID()}@example.com`;
}

function identityUnder(signUp: SignUpPolicy) {
  return createIdentity(database, { ...testIdentityOptions, signUp });
}

async function invitationFrom(identity: ReturnType<typeof identityUnder>, email: string) {
  const { actor } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });
  await updateWorkspaceSettings(database, actor, {
    companyName: "Gent Studio BV",
    defaultVatRate: "21",
    taxName: "VAT",
    paymentTermDays: 30,
    invoiceEmailAddress: "office@gentstudio.example",
  });
  await inviteColleague(database, actor, { email, role: "member" }, { transport, appUrl: "https://huygen.example" });
  const [sent] = transport.sentEmails().filter(({ to }) => to.includes(email));
  return sent!.text.match(/invitations\/([\w-]+)/)![1]!;
}

describe("signing up under first", () => {
  it("lets the first account sign up and own its workspace", async () => {
    const identity = identityUnder("first");

    expect(await identity.signUpIsOpen()).toBe(true);
    const { sessionCookies } = await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });

    expect((await identity.authenticate(sessionHeaders(sessionCookies))).role).toBe("owner");
  });

  it("refuses a second account that signs up by itself", async () => {
    const identity = identityUnder("first");
    await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });

    expect(await identity.signUpIsOpen()).toBe(false);
    const email = uniqueEmail();
    await expect(identity.signUp({ name: "Grace Hopper", email, password })).rejects.toThrow(
      new SignUpClosed().message,
    );
    await expect(identity.signIn({ email, password })).rejects.toThrow();
  });

  it("says why sign up is closed and what to do", () => {
    expect(new SignUpClosed().message).toBe("Sign up is closed on this server. Ask someone in a workspace to invite you.");
  });

  it("lets only one of two first sign ups at the same moment in", async () => {
    const identity = identityUnder("first");
    const emails = [uniqueEmail(), uniqueEmail()];

    const outcomes = await Promise.allSettled(emails.map((email) => identity.signUp({ name: "Ada Lovelace", email, password })));

    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    const [refused] = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");
    expect(refused?.reason).toBeInstanceOf(SignUpClosed);
    const signIns = await Promise.allSettled(emails.map((email) => identity.signIn({ email, password })));
    expect(signIns.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  });

  it("lets an invited colleague sign up through the invitation", async () => {
    const identity = identityUnder("first");
    const email = uniqueEmail();
    const token = await invitationFrom(identity, email);

    const { actor } = await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(actor.role).toBe("member");
  });
});

describe("signing up under open", () => {
  it("lets anyone sign up", async () => {
    const identity = identityUnder("open");
    await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });

    expect(await identity.signUpIsOpen()).toBe(true);
    const { actor } = await identity.signUp({ name: "Grace Hopper", email: uniqueEmail(), password });

    expect(actor.role).toBe("owner");
  });

  it("lets an invited colleague sign up through the invitation", async () => {
    const identity = identityUnder("open");
    const email = uniqueEmail();
    const token = await invitationFrom(identity, email);

    const { actor } = await identity.signUpThroughInvitation({ token, name: "Grace Hopper", email, password });

    expect(actor.role).toBe("member");
  });
});

describe("the default", () => {
  it("is first", async () => {
    const identity = createIdentity(database, { secret: testIdentityOptions.secret });
    await identity.signUp({ name: "Ada Lovelace", email: uniqueEmail(), password });

    await expect(identity.signUp({ name: "Grace Hopper", email: uniqueEmail(), password })).rejects.toThrow(SignUpClosed);
  });
});
