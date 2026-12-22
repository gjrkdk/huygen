import { randomUUID } from "node:crypto";
import { agentEvents, asMachine, asMemberUser, closeDatabase, createDatabase, machines } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { createIdentity, type Actor } from "../../identity/identity";
import { hashOfToken } from "../../identity/invitations";
import { machineOfToken, reportAgentEvent, UnknownMachineToken, type AgentEvent } from "./agent-events";
import { addMachine, changeMachine, listMachines, MachineNotFound, revokeMachine } from "./machines";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const receivedAt = new Date("2026-12-22T10:00:00Z");

const prompt: AgentEvent = {
  agent: "Claude Code",
  sessionId: "5e5510f1-0000-4000-8000-000000000001",
  kind: "prompt",
  at: new Date("2026-12-22T09:59:58Z"),
  place: { kind: "repository", id: "acme/portal", name: "acme/portal" },
  branch: "main",
};

async function user(): Promise<Actor> {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

async function report(token: string, event: Partial<AgentEvent> = {}, now = receivedAt) {
  await reportAgentEvent(database, await machineOfToken(database, token), { ...prompt, ...event }, now);
}

function eventsOf({ userId }: Actor) {
  return asMemberUser(database, userId, (transaction) => transaction.select().from(agentEvents).orderBy(agentEvents.occurredAt));
}

describe("a machine", () => {
  it("is added with a name and the answer about prompts, and is listed without its token", async () => {
    const ada = await user();

    const { machine, token } = await addMachine(database, ada, { name: "  Laptop ", typesPrompts: true });

    expect(machine).toEqual({ id: expect.any(String), name: "Laptop", typesPrompts: true, addedAt: expect.any(Date), lastReportedAt: null, revokedAt: null });
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(await listMachines(database, ada)).toEqual([machine]);
  });

  it("keeps only a hash of its token", async () => {
    const ada = await user();
    const { token } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });

    const stored = await asMemberUser(database, ada.userId, (transaction) => transaction.select().from(machines));

    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it("needs a name of at most 100 characters", async () => {
    const ada = await user();

    expect(await invalidFieldsOf(addMachine(database, ada, { name: " ", typesPrompts: true }))).toEqual({ name: "Enter a name for the machine." });
    expect(await invalidFieldsOf(addMachine(database, ada, { name: "a".repeat(101), typesPrompts: true }))).toEqual({
      name: "Keep the name to 100 characters.",
    });
  });

  it("is renamed and gets another answer about prompts", async () => {
    const ada = await user();
    const { machine } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });

    const changed = await changeMachine(database, ada, machine.id, { name: "Server", typesPrompts: false });

    expect(changed).toEqual({ ...machine, name: "Server", typesPrompts: false });
    expect(await listMachines(database, ada)).toEqual([changed]);
  });

  it("stays listed as revoked with what it reported, and reports nothing anymore", async () => {
    const ada = await user();
    const { machine, token } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });
    await report(token);
    const known = await machineOfToken(database, token);

    await revokeMachine(database, ada, machine.id, new Date("2026-12-22T11:00:00Z"));

    expect(await listMachines(database, ada)).toEqual([{ ...machine, lastReportedAt: receivedAt, revokedAt: new Date("2026-12-22T11:00:00Z") }]);
    await expect(machineOfToken(database, token)).rejects.toThrow(UnknownMachineToken);
    await expect(reportAgentEvent(database, known, { ...prompt, kind: "stop" }, receivedAt)).rejects.toThrow(UnknownMachineToken);
    expect(await eventsOf(ada)).toHaveLength(1);
  });

  it("keeps the moment it was revoked when it is revoked again", async () => {
    const ada = await user();
    const { machine } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });
    await revokeMachine(database, ada, machine.id, new Date("2026-12-22T11:00:00Z"));

    await revokeMachine(database, ada, machine.id, new Date("2026-12-22T12:00:00Z"));

    expect((await listMachines(database, ada))[0]!.revokedAt).toEqual(new Date("2026-12-22T11:00:00Z"));
  });

  it("belongs to its user only", async () => {
    const [ada, grace] = [await user(), await user()];
    const { machine, token } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });
    await report(token);
    const asOwnerOfTheSameWorkspace: Actor = { ...grace, workspaceId: ada.workspaceId };
    const adaElsewhere: Actor = { ...ada, workspaceId: grace.workspaceId };

    for (const other of [grace, asOwnerOfTheSameWorkspace]) {
      expect(await listMachines(database, other)).toEqual([]);
      await expect(changeMachine(database, other, machine.id, { name: "Mine", typesPrompts: false })).rejects.toThrow(MachineNotFound);
      await expect(revokeMachine(database, other, machine.id)).rejects.toThrow(MachineNotFound);
      expect(await eventsOf(other)).toEqual([]);
    }
    expect(await database.select().from(machines)).toEqual([]);
    expect(await database.select().from(agentEvents)).toEqual([]);
    expect(await listMachines(database, adaElsewhere)).toHaveLength(1);
  });

  it("is not found by an id that is no id", async () => {
    await expect(revokeMachine(database, await user(), "laptop")).rejects.toThrow(MachineNotFound);
  });
});

describe("the token of a machine", () => {
  it("shows the database its own machine only, to read", async () => {
    const ada = await user();
    const { machine, token } = await addMachine(database, ada, { name: "Laptop", typesPrompts: true });
    await addMachine(database, ada, { name: "Server", typesPrompts: false });
    await report(token);

    const visible = await asMachine(database, hashOfToken(token), async (transaction) => ({
      machines: await transaction.select({ id: machines.id }).from(machines),
      changed: await transaction.update(machines).set({ name: "Taken" }).returning(),
      events: await transaction.select().from(agentEvents),
    }));

    expect(visible).toEqual({ machines: [{ id: machine.id }], changed: [], events: [] });
  });

  it("is refused when no machine has it", async () => {
    await expect(machineOfToken(database, "no-such-token")).rejects.toThrow(UnknownMachineToken);
  });
});

describe("a reported event", () => {
  async function machine() {
    const ada = await user();
    return { ada, ...(await addMachine(database, ada, { name: "Laptop", typesPrompts: true })) };
  }

  it("is stored with the agent, session, kind, time, place and branch, and shows when the machine last reported", async () => {
    const { ada, token, machine: laptop } = await machine();

    await report(token);

    expect(await eventsOf(ada)).toEqual([
      {
        userId: ada.userId,
        machineId: laptop.id,
        agent: "Claude Code",
        sessionId: prompt.sessionId,
        kind: "prompt",
        reportedAt: prompt.at,
        occurredAt: prompt.at,
        placeKind: "repository",
        placeId: "acme/portal",
        placeName: "acme/portal",
        branch: "main",
      },
    ]);
    expect((await listMachines(database, ada))[0]!.lastReportedAt).toEqual(receivedAt);
  });

  it("can happen in a folder without a branch", async () => {
    const { ada, token } = await machine();

    await report(token, { place: { kind: "folder", id: "notes", name: "notes" }, branch: null });

    expect(await eventsOf(ada)).toEqual([expect.objectContaining({ placeKind: "folder", placeId: "notes", branch: null })]);
  });

  it("is stored once when it is reported twice, also when its time is far off", async () => {
    const { ada, token } = await machine();
    const farOff = { kind: "stop", at: new Date("2026-12-22T03:00:00Z") } as const;

    await report(token);
    await report(token);
    await report(token, farOff, receivedAt);
    await report(token, farOff, new Date("2026-12-22T10:00:07Z"));

    expect((await eventsOf(ada)).map(({ kind, occurredAt }) => ({ kind, occurredAt }))).toEqual([
      { kind: "prompt", occurredAt: prompt.at },
      { kind: "stop", occurredAt: receivedAt },
    ]);
  });

  it.each([
    ["2026-12-22T09:55:00Z", "2026-12-22T09:55:00Z"],
    ["2026-12-22T10:05:00Z", "2026-12-22T10:05:00Z"],
    ["2026-12-22T09:54:59Z", "2026-12-22T10:00:00Z"],
    ["2026-12-22T10:05:01Z", "2026-12-22T10:00:00Z"],
    ["1970-01-01T00:00:00Z", "2026-12-22T10:00:00Z"],
  ])("reported for %s and received at 10:00 counts at %s", async (at, counted) => {
    const { ada, token } = await machine();

    await report(token, { at: new Date(at) });

    expect((await eventsOf(ada)).map(({ occurredAt }) => occurredAt)).toEqual([new Date(counted)]);
  });

  it("is refused with a blank, too long or unprintable name, session, place or branch", async () => {
    const { ada, token } = await machine();

    expect(await invalidFieldsOf(report(token, { agent: " ", sessionId: "s".repeat(201), branch: "b".repeat(501) }))).toEqual({
      agent: "Give the agent in 1 to 200 characters on one line.",
      sessionId: "Give the session id in 1 to 200 characters on one line.",
      branch: "Give the branch in 1 to 500 characters on one line, or null.",
    });
    expect(await invalidFieldsOf(report(token, { place: { kind: "folder", id: "a\u0000b", name: "notes" } }))).toEqual({
      place: "Give the id and the name of the place in 1 to 500 characters on one line.",
    });
    expect(await invalidFieldsOf(report(token, { at: new Date("0000-01-01T00:00:00Z") }))).toEqual({
      at: "Give the time on the machine, from 1970 up to and including 9999.",
    });
    expect(await eventsOf(ada)).toEqual([]);
  });
});
