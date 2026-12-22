import { createDatabase } from "@huygen/domain";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { createApi } from "../src/index";
import { expectInvalidInput, get, joined, post, send, sharedDatabaseOptions, signUp, api as sharedApi } from "./api";
import { connect } from "./mcp-client";

const database = createDatabase(inject("databaseUrl"));
afterAll(() => database.$client.end());
afterEach(() => vi.restoreAllMocks());

interface Machine {
  id: string;
  name: string;
  typesPrompts: boolean;
  addedAt: string;
  lastReportedAt: string | null;
  revokedAt: string | null;
}

const place = { kind: "repository", id: "acme/portal", name: "acme/portal" };

function promptNow() {
  return { agent: "Claude Code", sessionId: "session-1", kind: "prompt", at: new Date().toISOString(), place, branch: "main" };
}

function report(token: string | undefined, event: object = promptNow(), through: Pick<typeof sharedApi, "request"> = sharedApi) {
  return through.request("/v1/agent-events", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(event),
  });
}

async function addedMachine(cookie: string, name = "Laptop") {
  const response = await post("/v1/profile/machines", { name, typesPrompts: true }, cookie);
  expect(response.status).toBe(201);
  return (await response.json()) as { machine: Machine; token: string };
}

async function listed(cookie: string) {
  const response = await get("/v1/profile/machines", { cookie });
  expect(response.status).toBe(200);
  return (await response.json()) as { machines: Machine[]; address: string };
}

function storedFor(userId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.user_id', ${userId}, true)`;
    return { machines: await sql`select * from machines`, events: await sql<{ kind: string }[]>`select * from agent_events` };
  });
}

describe("the machines on a profile", () => {
  it("are added with a token that no later answer shows", async () => {
    const { cookie } = await signUp();

    const { machine, token } = await addedMachine(cookie);

    expect(machine).toEqual({ id: expect.any(String), name: "Laptop", typesPrompts: true, addedAt: expect.any(String), lastReportedAt: null, revokedAt: null });
    const later = await listed(cookie);
    expect(later).toEqual({ machines: [machine], address: "http://localhost" });
    expect(JSON.stringify(later)).not.toContain(token);
  });

  it("need a name and the answer about prompts", async () => {
    const { cookie } = await signUp();

    await expectInvalidInput(await post("/v1/profile/machines", { name: " ", typesPrompts: true }, cookie), { name: "Enter a name for the machine." });
    await expectInvalidInput(await post("/v1/profile/machines", { name: "Laptop" }, cookie), {
      typesPrompts: "Say whether you type the prompts on this machine yourself.",
    });
  });

  it("are renamed, with another answer about prompts", async () => {
    const { cookie } = await signUp();
    const { machine } = await addedMachine(cookie);

    const response = await send("PUT", `/v1/profile/machines/${machine.id}`, { name: "Server", typesPrompts: false }, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...machine, name: "Server", typesPrompts: false });
  });

  it("are revoked, stay listed and report nothing anymore", async () => {
    const { cookie, session } = await signUp();
    const { machine, token } = await addedMachine(cookie);
    expect((await report(token)).status).toBe(204);

    expect((await send("DELETE", `/v1/profile/machines/${machine.id}/token`, undefined, cookie)).status).toBe(204);

    expect((await listed(cookie)).machines).toEqual([{ ...machine, lastReportedAt: expect.any(String), revokedAt: expect.any(String) }]);
    expect((await report(token, { ...promptNow(), kind: "stop" })).status).toBe(401);
    expect((await storedFor(session.user.id)).events).toHaveLength(1);
  });

  it("are out of reach of everyone else, the owner of the workspace included", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    const { machine } = await addedMachine(member.cookie);

    expect((await listed(owner.cookie)).machines).toEqual([]);
    expect((await send("PUT", `/v1/profile/machines/${machine.id}`, { name: "Mine", typesPrompts: false }, owner.cookie)).status).toBe(404);
    expect((await send("DELETE", `/v1/profile/machines/${machine.id}/token`, undefined, owner.cookie)).status).toBe(404);
    expect((await listed(member.cookie)).machines).toEqual([machine]);
  });

  it("need a signed in user, and the token of a machine is none", async () => {
    const { cookie } = await signUp();
    const { token } = await addedMachine(cookie);

    expect((await get("/v1/profile/machines")).status).toBe(401);
    expect((await get("/v1/profile/machines", { authorization: `Bearer ${token}` })).status).toBe(401);
    expect((await get("/v1/time-entries", { authorization: `Bearer ${token}` })).status).toBe(401);
  });

  it("cannot be managed over MCP", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.length).toBeGreaterThan(0);
    expect(tools.filter(({ name, description }) => /machine|token/i.test(`${name} ${description}`))).toEqual([]);
  });
});

describe("reporting an agent event", () => {
  it("answers without a body and shows when the machine last reported", async () => {
    const { cookie } = await signUp();
    const { token } = await addedMachine(cookie);

    const response = await report(token);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect((await listed(cookie)).machines[0]!.lastReportedAt).not.toBeNull();
  });

  it("takes every kind of event, in a repository or a folder, with or without a branch", async () => {
    const { cookie, session } = await signUp();
    const { token } = await addedMachine(cookie);
    const withoutBranch = { ...promptNow(), branch: undefined };
    const kinds = ["session_start", "prompt", "stop", "sign_of_life", "session_end"];

    for (const kind of kinds) {
      expect((await report(token, { ...withoutBranch, kind, place: { kind: "folder", id: "notes", name: "notes" } })).status).toBe(204);
    }

    expect((await storedFor(session.user.id)).events.map(({ kind }) => kind).sort()).toEqual([...kinds].sort());
  });

  it("stores the same event once", async () => {
    const { cookie, session } = await signUp();
    const { token } = await addedMachine(cookie);
    const event = promptNow();

    expect((await report(token, event)).status).toBe(204);
    expect((await report(token, event)).status).toBe(204);

    expect((await storedFor(session.user.id)).events).toHaveLength(1);
  });

  it("drops unknown fields and neither stores nor logs anything of them", async () => {
    const { cookie, session } = await signUp();
    const { token } = await addedMachine(cookie);
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const secret = "the prompt text nobody may see";

    const response = await report(token, { ...promptNow(), prompt: secret, last_assistant_message: secret, place: { ...place, path: secret } });
    const refused = await report(token, { ...promptNow(), kind: "answer", prompt: secret });

    expect(response.status).toBe(204);
    expect(refused.status).toBe(422);
    expect(await refused.text()).not.toContain(secret);
    const stored = await storedFor(session.user.id);
    expect(stored.events).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(JSON.stringify(logged.flatMap(({ mock }) => mock.calls))).not.toContain(secret);
  });

  it("refuses an event that is not complete", async () => {
    const { cookie } = await signUp();
    const { token } = await addedMachine(cookie);

    await expectInvalidInput(await report(token, { ...promptNow(), at: "yesterday", place: { kind: "repository" } }), {
      at: expect.any(String),
      place: expect.any(String),
    });
  });

  it("refuses an unknown token and a request without one with 401, before it looks at the event", async () => {
    for (const token of [undefined, "no-such-token"]) {
      const response = await report(token, {});
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Huygen does not know this token, or its machine was revoked." });
    }
  });

  it("does not take a session cookie for a token", async () => {
    const { cookie } = await signUp();

    expect((await post("/v1/agent-events", promptNow(), cookie)).status).toBe(401);
  });

  it("is limited per token and answers 429 above the limit", async () => {
    const limited = createApi({ ...sharedDatabaseOptions, agentEventsPerMinute: 3 });
    const { cookie, session } = await signUp();
    const [{ token }, { token: other }] = [await addedMachine(cookie), await addedMachine(cookie, "Server")];
    for (let sent = 1; sent <= 3; sent++) expect((await report(token, { ...promptNow(), sessionId: `session-${sent}` }, limited)).status).toBe(204);

    const refused = await report(token, { ...promptNow(), sessionId: "session-4" }, limited);

    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "This machine reports too much. Try again later." });
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await storedFor(session.user.id)).events).toHaveLength(3);
    expect((await report(other, promptNow(), limited)).status).toBe(204);
  });
});
