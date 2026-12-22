import { randomUUID } from "node:crypto";
import { agentEvents, asMemberUser, closeDatabase, createDatabase } from "@huygen/db";
import { afterAll, describe, expect, inject, it } from "vitest";
import { testIdentityOptions } from "../../../test/identity";
import { invalidFieldsOf } from "../../../test/invalid-input";
import { createIdentity, type Actor } from "../../identity/identity";
import { machineOfToken, reportAgentEvent, type AgentEvent, type AgentPlace } from "./agent-events";
import { AgentSessionNotFound, deleteAgentSession, listAgentSessions } from "./agent-sessions";
import { addMachine, revokeMachine } from "./machines";

const database = createDatabase(inject("databaseUrl"));
const identity = createIdentity(database, testIdentityOptions);
afterAll(() => closeDatabase(database));

const portal: AgentPlace = { kind: "repository", id: "acme/portal", name: "acme/portal" };
const notes: AgentPlace = { kind: "folder", id: "notes", name: "notes" };
const day = { date: "2026-12-22", timeZone: "Europe/Amsterdam" };

async function user(): Promise<Actor> {
  return (await identity.signUp({ name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password: "correct horse battery" })).actor;
}

async function userWithMachine(name = "Laptop", owner?: Actor) {
  const ada = owner ?? (await user());
  const { machine, token } = await addMachine(database, ada, { name, typesPrompts: true });
  async function report(kind: AgentEvent["kind"], localTime: string, event: Partial<AgentEvent> = {}) {
    const at = new Date(`${localTime.includes("T") ? localTime : `2026-12-22T${localTime}`}+01:00`);
    await reportAgentEvent(database, await machineOfToken(database, token), { agent: "Claude Code", sessionId: "one", kind, at, place: portal, branch: "main", ...event }, at);
  }
  return { ada, machine, report };
}

async function userWithTheSameSessionIdThreeTimes() {
  const { ada, report } = await userWithMachine("Laptop");
  const { report: reportFromServer } = await userWithMachine("Server", ada);
  await report("prompt", "09:00:00");
  await report("stop", "09:10:00");
  await reportFromServer("prompt", "09:01:00");
  await reportFromServer("stop", "09:21:00");
  await report("prompt", "09:02:00", { agent: "Codex" });
  await report("stop", "09:32:00", { agent: "Codex" });
  return {
    ada,
    sessions: [
      { agent: "Claude Code", machine: "Laptop", minutes: 10, prompts: 1 },
      { agent: "Claude Code", machine: "Server", minutes: 20, prompts: 1 },
      { agent: "Codex", machine: "Laptop", minutes: 30, prompts: 1 },
    ],
  };
}

async function sessionsOf(ada: Actor) {
  const days = await listAgentSessions(database, ada, day);
  return days.flatMap(({ sessions }) => sessions.map(({ agent, machine, minutes, prompts }) => ({ agent, machine: machine.name, minutes, prompts })));
}

async function stretchesOf(ada: Actor) {
  const days = await listAgentSessions(database, ada, day);
  return days.flatMap(({ sessions }) => sessions.flatMap(({ stretches }) => stretches.map(({ start, end, prompts, endedWithoutStop }) => ({ start, end, prompts, endedWithoutStop }))));
}

describe("a work stretch", () => {
  it("runs from the prompt that opens it to the stop, with the prompts in between", async () => {
    const { ada, report } = await userWithMachine();
    await report("session_start", "09:00:00");
    await report("prompt", "09:05:00");
    await report("prompt", "09:12:00");
    await report("stop", "09:20:00");
    await report("prompt", "09:30:00");
    await report("stop", "09:31:00");

    expect(await stretchesOf(ada)).toEqual([
      { start: "09:05", end: "09:20", prompts: 2, endedWithoutStop: false },
      { start: "09:30", end: "09:31", prompts: 1, endedWithoutStop: false },
    ]);
  });

  it("is not opened by a stop, a sign of life or a session that only starts and ends", async () => {
    const { ada, report } = await userWithMachine();
    await report("session_start", "09:00:00");
    await report("stop", "09:01:00");
    await report("sign_of_life", "09:02:00");
    await report("session_end", "09:03:00");

    expect(await listAgentSessions(database, ada, day)).toEqual([]);
  });

  it("without a stop ends at the last event of its session and is marked", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("sign_of_life", "09:05:00");
    await report("sign_of_life", "09:10:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "09:00", end: "09:10", prompts: 1, endedWithoutStop: true }]);
  });

  it("goes on when a prompt arrives exactly 15 minutes after its last event", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("sign_of_life", "09:05:00");
    await report("prompt", "09:20:00");
    await report("stop", "09:30:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "09:00", end: "09:30", prompts: 2, endedWithoutStop: false }]);
  });

  it("is closed at its last event by a prompt that arrives later than that, which opens a new one", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("sign_of_life", "09:05:00");
    await report("prompt", "09:20:01");
    await report("stop", "09:30:00");

    expect(await stretchesOf(ada)).toEqual([
      { start: "09:00", end: "09:05", prompts: 1, endedWithoutStop: true },
      { start: "09:20", end: "09:30", prompts: 1, endedWithoutStop: false },
    ]);
  });

  it("is closed by a stop, however long the agent was silent before it", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("stop", "09:40:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "09:00", end: "09:40", prompts: 1, endedWithoutStop: false }]);
  });

  it("of a killed session does not run on until the session is resumed the next day", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "2026-12-21T16:00:00");
    await report("sign_of_life", "2026-12-21T16:05:00");
    await report("session_start", "09:00:00");
    await report("prompt", "09:01:00");
    await report("stop", "09:10:00");

    expect(await stretchesOf(ada)).toEqual([
      { start: "09:01", end: "09:10", prompts: 1, endedWithoutStop: false },
      { start: "16:00", end: "16:05", prompts: 1, endedWithoutStop: true },
    ]);
  });

  it("of an interrupted session does not run on until its terminal is closed the next day", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "2026-12-21T16:00:00");
    await report("sign_of_life", "2026-12-21T16:05:00");
    await report("session_end", "09:00:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "16:00", end: "16:05", prompts: 1, endedWithoutStop: true }]);
  });

  it("goes on to its stop when the session starts again halfway a long silence", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("session_start", "09:20:00");
    await report("stop", "09:30:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "09:00", end: "09:30", prompts: 1, endedWithoutStop: false }]);
  });

  it("starts anew for a prompt in the same second as the stop before it", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("prompt", "09:10:00");
    await report("stop", "09:10:00");
    await report("stop", "09:20:00");

    expect(await stretchesOf(ada)).toEqual([
      { start: "09:00", end: "09:10", prompts: 1, endedWithoutStop: false },
      { start: "09:10", end: "09:20", prompts: 1, endedWithoutStop: false },
    ]);
  });

  it("is closed by a stop in the same second as the prompt that opened it", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("stop", "09:00:00");

    expect(await stretchesOf(ada)).toEqual([{ start: "09:00", end: "09:00", prompts: 1, endedWithoutStop: false }]);

    await report("prompt", "09:14:00");
    await report("stop", "09:15:00");

    expect(await stretchesOf(ada)).toEqual([
      { start: "09:00", end: "09:00", prompts: 1, endedWithoutStop: false },
      { start: "09:14", end: "09:15", prompts: 1, endedWithoutStop: false },
    ]);
    expect((await listAgentSessions(database, ada, day)).map(({ minutes }) => minutes)).toEqual([1]);
  });

  it("belongs to the place and branch of the prompt that opened it", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("prompt", "09:05:00", { place: notes, branch: null });
    await report("stop", "09:10:00", { place: notes, branch: null });
    await report("prompt", "09:20:00", { place: notes, branch: null });
    await report("stop", "09:30:00", { place: portal, branch: "other" });

    const [today] = await listAgentSessions(database, ada, day);

    expect(today!.sessions).toHaveLength(1);
    expect(today!.sessions[0]!.stretches.map(({ place, branch }) => ({ place, branch }))).toEqual([
      { place: portal, branch: "main" },
      { place: notes, branch: null },
    ]);
  });
});

describe("the agent sessions of a day", () => {
  it("show the agent, the machine, from when to when, the agent time, the prompts and the stretches", async () => {
    const { ada, machine, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await report("stop", "09:10:00");
    await report("prompt", "10:00:00");
    await report("prompt", "10:01:00");
    await report("sign_of_life", "10:05:00");

    expect(await listAgentSessions(database, ada, day)).toEqual([
      {
        date: "2026-12-22",
        minutes: 15,
        sideBySide: false,
        sessions: [
          {
            id: expect.any(String),
            agent: "Claude Code",
            machine: { id: machine.id, name: "Laptop" },
            start: "09:00",
            end: "10:05",
            startsAt: new Date("2026-12-22T08:00:00Z"),
            endsAt: new Date("2026-12-22T09:05:00Z"),
            minutes: 15,
            prompts: 3,
            endedWithoutStop: true,
            stretches: [
              expect.objectContaining({ start: "09:00", end: "09:10", place: portal, branch: "main", prompts: 1, endedWithoutStop: false }),
              expect.objectContaining({ start: "10:00", end: "10:05", place: portal, branch: "main", prompts: 2, endedWithoutStop: true }),
            ],
          },
        ],
      },
    ]);
  });

  it("each hold the work of that day of a session on two days, a stretch past midnight counting on the day it starts", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "2026-12-21T23:50:00");
    await report("stop", "00:20:00");
    await report("prompt", "00:30:00");
    await report("stop", "00:35:00");

    const days = await listAgentSessions(database, ada, day);

    expect(days.map(({ date, minutes, sessions }) => ({ date, minutes, sessions: sessions.map(({ start, end }) => ({ start, end })) }))).toEqual([
      { date: "2026-12-22", minutes: 5, sessions: [{ start: "00:30", end: "00:35" }] },
      { date: "2026-12-21", minutes: 30, sessions: [{ start: "23:50", end: "00:20" }] },
    ]);
    expect(days[0]!.sessions[0]!.id).toBe(days[1]!.sessions[0]!.id);
    expect((await listAgentSessions(database, ada, { ...day, timeZone: "UTC" })).map(({ date, minutes }) => ({ date, minutes }))).toEqual([{ date: "2026-12-21", minutes: 35 }]);
    expect((await listAgentSessions(database, ada, { ...day, date: "2026-12-21" })).map(({ date, minutes }) => ({ date, minutes }))).toEqual([{ date: "2026-12-21", minutes: 30 }]);
  });

  it("cover the day asked and the 7 days before it", async () => {
    const { ada, report } = await userWithMachine();
    for (const [sessionId, date] of [["a", "2026-12-14"], ["b", "2026-12-15"], ["c", "2026-12-22"], ["d", "2026-12-23"]] as const) {
      await report("prompt", `${date}T12:00:00`, { sessionId });
      await report("stop", `${date}T12:10:00`, { sessionId });
    }

    expect((await listAgentSessions(database, ada, day)).map(({ date }) => date)).toEqual(["2026-12-22", "2026-12-15"]);
  });

  it("each count in full when they ran side by side, which the day says", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00", { sessionId: "one" });
    await report("prompt", "09:10:00", { sessionId: "two" });
    await report("stop", "09:30:00", { sessionId: "one" });
    await report("stop", "09:40:00", { sessionId: "two" });
    await report("prompt", "2026-12-21T09:00:00", { sessionId: "one" });
    await report("stop", "2026-12-21T09:30:00", { sessionId: "one" });
    await report("prompt", "2026-12-21T09:30:00", { sessionId: "two" });
    await report("stop", "2026-12-21T09:45:00", { sessionId: "two" });

    const days = await listAgentSessions(database, ada, day);

    expect(days.map(({ minutes, sideBySide, sessions }) => ({ minutes, sideBySide, each: sessions.map((session) => session.minutes) }))).toEqual([
      { minutes: 60, sideBySide: true, each: [30, 30] },
      { minutes: 45, sideBySide: false, each: [30, 15] },
    ]);
  });

  it("are told apart by their machine and their agent when these use the same session id", async () => {
    const { ada, sessions } = await userWithTheSameSessionIdThreeTimes();

    expect(await sessionsOf(ada)).toEqual(sessions);
  });

  it("stay when their machine is revoked", async () => {
    const { ada, machine, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    await revokeMachine(database, ada, machine.id);

    expect(await stretchesOf(ada)).toHaveLength(1);
  });

  it("need a date and a time zone", async () => {
    const ada = await user();

    expect(await invalidFieldsOf(listAgentSessions(database, ada, { date: "today", timeZone: "Mars" }))).toEqual({
      date: "Give a date such as 2026-12-18.",
      timeZone: "Give a time zone such as Europe/Amsterdam.",
    });
  });
});

describe("deleting an agent session", () => {
  function storedSessionsOf({ userId }: Actor) {
    return asMemberUser(database, userId, (transaction) => transaction.selectDistinct({ sessionId: agentEvents.sessionId }).from(agentEvents));
  }

  it("removes all its events, on every day, and leaves the other sessions", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "2026-12-21T09:00:00");
    await report("prompt", "09:00:00");
    await report("stop", "09:10:00");
    await report("prompt", "10:00:00", { sessionId: "two" });
    const [today] = await listAgentSessions(database, ada, day);

    await deleteAgentSession(database, ada, today!.sessions[0]!.id);

    expect(await stretchesOf(ada)).toEqual([{ start: "10:00", end: "10:00", prompts: 1, endedWithoutStop: true }]);
    expect(await storedSessionsOf(ada)).toEqual([{ sessionId: "two" }]);
    await expect(deleteAgentSession(database, ada, today!.sessions[0]!.id)).rejects.toThrow(AgentSessionNotFound);
  });

  it.each([0, 1, 2])("leaves the sessions with the same id of another machine or another agent, deleting number %i", async (index) => {
    const { ada, sessions } = await userWithTheSameSessionIdThreeTimes();
    const [today] = await listAgentSessions(database, ada, day);

    await deleteAgentSession(database, ada, today!.sessions[index]!.id);

    expect(await sessionsOf(ada)).toEqual(sessions.toSpliced(index, 1));
  });

  it("is refused to anyone else, who does not see the session either", async () => {
    const { ada, report } = await userWithMachine();
    await report("prompt", "09:00:00");
    const [today] = await listAgentSessions(database, ada, day);
    const grace = await user();

    for (const other of [grace, { ...grace, workspaceId: ada.workspaceId }]) {
      expect(await listAgentSessions(database, other, day)).toEqual([]);
      await expect(deleteAgentSession(database, other, today!.sessions[0]!.id)).rejects.toThrow(AgentSessionNotFound);
    }
    expect(await stretchesOf(ada)).toHaveLength(1);
  });

  it.each(["", "nonsense", Buffer.from("[1,2,3]").toString("base64url"), Buffer.from('["laptop","Claude Code","one"]').toString("base64url")])("is refused for the id %j", async (id) => {
    await expect(deleteAgentSession(database, await user(), id)).rejects.toThrow(AgentSessionNotFound);
  });
});
