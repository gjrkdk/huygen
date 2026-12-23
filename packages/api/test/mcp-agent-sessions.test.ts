import { addDays } from "@huygen/domain";
import { describe, expect, it, vi } from "vitest";
import { readOnlyRefusal } from "../src/mcp";
import { addProject, daysAgo, finishedSession, place, reportedSession, timeZone, today } from "./agent-reports";
import { get, joined, send, signUp } from "./api";
import { call, connect, textOf, type Access, type McpClient } from "./mcp-client";

interface Day {
  date: string;
  minutes: number;
  sessions: { id: string; start: string; end: string; booking: { timeEntry: { id: string } } | null }[];
}

const day = () => ({ date: today(), timeZone });

async function listed(client: McpClient) {
  const result = await client.callTool({ name: "list_agent_sessions", arguments: day() });
  expect(result.isError).toBeFalsy();
  return { text: textOf(result), days: (result.structuredContent as { days: Day[] }).days };
}

async function connectedWithSession(access: Access = "full") {
  const { cookie } = await signUp();
  await finishedSession(cookie, 4);
  const projectId = await addProject(cookie);
  const { client } = await connect(cookie, access);
  const { days } = await listed(client);
  const session = days[0]!.sessions[0]!;
  return { cookie, client, projectId, session, booking: { sessionId: session.id, date: days[0]!.date, timeZone } };
}

function chooseProject(cookie: string, sessionId: string, projectId: string) {
  return send("PUT", `/v1/agent-sessions/${sessionId}/project`, { place, projectId }, cookie);
}

describe("list_agent_sessions", () => {
  it("lists what the REST API lists, with a short text", async () => {
    const { cookie, client, session, projectId } = await connectedWithSession();
    await chooseProject(cookie, session.id, projectId);

    const { days, text } = await listed(client);

    expect({ days }).toEqual(await (await get(`/v1/agent-sessions?date=${today()}&timeZone=${timeZone}`, { cookie })).json());
    expect(days).toMatchObject([{ minutes: 4, sessions: [{ agent: "Claude Code", minutes: 4, prompts: 1, places: [{ ...place, projectId }] }] }]);
    expect(text).toMatch(/^1 agent session from .+ to .+\. Agent time is insight, not hours:\n.+, 0:04 h of agent time\n/);
    expect(text).toContain(`\n- ${session.start} to ${session.end}, Claude Code in acme/portal (project Website (Acme)): 0:04 h, 1 prompt (session ${session.id})`);
    await client.close();
  });

  it("says that no project is chosen for a place without one", async () => {
    const { client } = await connectedWithSession();

    const { days, text } = await listed(client);

    expect(days).toMatchObject([{ sessions: [{ places: [{ ...place, projectId: null, taskId: null }] }] }]);
    expect(text).toContain("Claude Code in acme/portal (no project chosen): 0:04 h");
    await client.close();
  });

  it("covers the day asked and the 7 days before it", async () => {
    const { client, booking } = await connectedWithSession();
    const listedOn = async (date: string) => (await client.callTool({ name: "list_agent_sessions", arguments: { date, timeZone } })).structuredContent;

    expect(await listedOn(addDays(booking.date, 7))).toMatchObject({ days: [{ date: booking.date }] });
    expect(await listedOn(addDays(booking.date, 8))).toEqual({ days: [] });
    await client.close();
  });

  it("says that sessions side by side each count in full, and which task a place has", async () => {
    const { cookie, client, session, projectId } = await connectedWithSession();
    const task = (await (await send("POST", "/v1/tasks", { name: "Development", billable: true }, cookie)).json()) as { id: string };
    await send("PUT", `/v1/projects/${projectId}/tasks`, { taskIds: [task.id] }, cookie);
    await send("PUT", `/v1/agent-sessions/${session.id}/project`, { place, projectId, taskId: task.id }, cookie);
    await finishedSession(cookie, 4);

    const { text } = await listed(client);

    expect(text).toMatch(/^2 agent sessions from .+\n.+, 0:08 h of agent time, with sessions side by side that each count in full\n/);
    expect(text).toContain(`Claude Code in acme/portal (project Website (Acme), task Development): 0:04 h`);
    await client.close();
  });

  it("marks a session without a stop", async () => {
    const { cookie } = await signUp();
    await reportedSession(cookie);
    const { client } = await connect(cookie);

    const { days, text } = await listed(client);

    expect(days).toMatchObject([{ sessions: [{ endedWithoutStop: true }] }]);
    expect(text).toMatch(/, ended without a stop or still at work$/);
    await client.close();
  });

  it("says that there are none, also to the owner about a member's", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    await finishedSession(member.cookie, 4);
    const { client } = await connect(owner.cookie);

    const { days, text } = await listed(client);

    expect(days).toEqual([]);
    expect(text).toMatch(/^There are no agent sessions from .+ to .+\.$/);
    await client.close();
  });

  it("is free with read only access", async () => {
    const { client, session } = await connectedWithSession("read_only");

    expect(session.booking).toBeNull();
    await client.close();
  });
});

describe("book_agent_session", () => {
  it("books the proposed hour on the project of the place, with source agent, once while it exists", async () => {
    const { cookie, client, session, projectId, booking } = await connectedWithSession();
    await chooseProject(cookie, session.id, projectId);

    const result = await client.callTool({ name: "book_agent_session", arguments: booking });
    const again = await client.callTool({ name: "book_agent_session", arguments: booking });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ project: { id: projectId }, task: null, note: null, source: "agent" });
    expect(textOf(result)).toMatch(/^Booked the agent session: logged 0:(05|10) on Website \(Acme\) on /);
    const { days, text } = await listed(client);
    expect(days[0]).toMatchObject({ minutes: 4, sessions: [{ booking: { timeEntry: { id: (result.structuredContent as { id: string }).id } } }] });
    expect(text).toMatch(/, booked as the user's hours$/);
    expect(again).toMatchObject({ isError: true, content: [{ type: "text", text: "This session is already booked on this day. Delete its hour to book it again." }] });
    await client.close();
  });

  it("takes another project, a task, times and a note", async () => {
    const { cookie, client, projectId, booking } = await connectedWithSession();
    const task = (await (await send("POST", "/v1/tasks", { name: "Development", billable: true }, cookie)).json()) as { id: string };
    await send("PUT", `/v1/projects/${projectId}/tasks`, { taskIds: [task.id] }, cookie);

    const result = await client.callTool({
      name: "book_agent_session",
      arguments: { ...booking, projectId, taskId: task.id, start: "09:00", end: "10:30", note: "Login" },
    });

    expect(result.structuredContent).toMatchObject({ date: booking.date, durationMinutes: 90, project: { id: projectId }, task: { id: task.id }, note: "Login", source: "agent" });
    await client.close();
  });

  it("is refused with the message of the use case, and books nothing", async () => {
    const { client, projectId, booking } = await connectedWithSession();
    const refusedWith = async (changes: Record<string, string>) => {
      const result = await client.callTool({ name: "book_agent_session", arguments: { ...booking, ...changes } });
      expect(result.isError).toBe(true);
      return textOf(result);
    };
    const logged = await client.callTool({ name: "log_time", arguments: { projectId: "", date: booking.date, duration: "1:00" } });

    expect(await refusedWith({})).toBe(textOf(logged));
    expect(await refusedWith({ projectId, start: "10:00", end: "09:00" })).toBe("The end must be later than the start.");
    expect(await refusedWith({ projectId, sessionId: "unknown" })).toBe("You have no such agent session.");
    expect((await listed(client)).days[0]!.sessions[0]!.booking).toBeNull();
    await client.close();
  });

  it("is refused with read only access", async () => {
    const { client, projectId, booking } = await connectedWithSession("read_only");

    const result = await client.callTool({ name: "book_agent_session", arguments: { ...booking, projectId } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: readOnlyRefusal("book_agent_session") }] });
    expect((await listed(client)).days[0]!.sessions[0]!.booking).toBeNull();
    await client.close();
  });
});

describe("the agent time in get_time_summary", () => {
  const period = () => ({ from: daysAgo(1), to: today() });

  async function summary(client: McpClient, filter: Record<string, string> = {}) {
    const result = await client.callTool({ name: "get_time_summary", arguments: { ...period(), timeZone, ...filter } });
    expect(result.isError).toBeFalsy();
    return { text: textOf(result), ...(result.structuredContent as { minutes: number; agentTime: unknown[] }) };
  }

  it("shows a member on a project to the owner, and the time without a project to the member alone", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    await finishedSession(member.cookie, 4);
    const projectId = await addProject(owner.cookie);
    const ownersApp = (await connect(owner.cookie)).client;
    const membersApp = (await connect(member.cookie)).client;
    const person = { id: member.session.user.id, name: "Grace Hopper" };

    expect(await summary(ownersApp)).toMatchObject({ minutes: 0, agentTime: [] });
    const unplaced = await summary(membersApp);
    expect(unplaced).toMatchObject({ minutes: 0, agentTime: [{ person, project: null, minutes: 4 }] });
    expect(unplaced.text).toMatch(/^No time from .+\.\nAgent time, which is insight and no part of the hours:\n {2}Grace Hopper without a project: 0:04 h$/);

    const { days } = await listed(membersApp);
    await chooseProject(member.cookie, days[0]!.sessions[0]!.id, projectId);

    const agentTime = [{ person, project: { id: projectId, name: "Website", client: { id: expect.any(String), name: "Acme" } }, minutes: 4 }];
    expect(await summary(membersApp)).toMatchObject({ agentTime });
    const seenByOwner = await summary(ownersApp);
    expect(seenByOwner).toMatchObject({ minutes: 0, agentTime });
    expect(seenByOwner.text).toContain("\n  Grace Hopper on Website (Acme): 0:04 h");
    await ownersApp.close();
    await membersApp.close();
  });

  it("follows the client and the project asked", async () => {
    const { cookie, client, session, projectId } = await connectedWithSession();
    const otherProjectId = await addProject(cookie, "App");
    expect((await summary(client)).agentTime).toHaveLength(1);
    expect((await summary(client, { projectId })).agentTime).toEqual([]);

    await chooseProject(cookie, session.id, projectId);
    const [{ project }] = (await summary(client)).agentTime as [{ project: { client: { id: string } } }];

    expect((await summary(client, { projectId, clientId: project.client.id })).agentTime).toHaveLength(1);
    expect((await summary(client, { projectId: otherProjectId })).agentTime).toEqual([]);
    expect((await summary(client, { projectId, clientId: otherProjectId })).agentTime).toEqual([]);
    await client.close();
  });

  it("takes the ids in capitals too, as the hours do", async () => {
    const { cookie, client, session, projectId } = await connectedWithSession();
    await chooseProject(cookie, session.id, projectId);

    expect((await summary(client, { projectId: projectId.toUpperCase() })).agentTime).toHaveLength(1);
    await client.close();
  });

  it("counts days in UTC without a time zone, and refuses one that does not exist", async () => {
    const { cookie } = await signUp();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T23:30:00Z") });
    await finishedSession(cookie, 4).finally(() => vi.useRealTimers());
    const { client } = await connect(cookie);
    const thatDay = { from: "2026-12-22", to: "2026-12-22" };

    const inUtc = await client.callTool({ name: "get_time_summary", arguments: thatDay });
    const inAmsterdam = await client.callTool({ name: "get_time_summary", arguments: { ...thatDay, timeZone } });
    const onMars = await client.callTool({ name: "get_time_summary", arguments: { ...thatDay, timeZone: "Mars" } });

    expect(inUtc.structuredContent).toMatchObject({ agentTime: [{ minutes: 4 }] });
    expect(inAmsterdam.structuredContent).toMatchObject({ agentTime: [] });
    expect(onMars).toMatchObject({ isError: true, content: [{ type: "text", text: "Give a time zone such as Europe/Amsterdam." }] });
    await client.close();
  });

  it.each([
    ["the first day there is", { from: "0001-01-01" }],
    ["the last day there is", { to: "9999-12-31" }],
    ["the first day to the last", { from: "0001-01-01", to: "9999-12-31" }],
  ])("keeps the hours and the agent time in a period that reaches %s", async (_, reach) => {
    const { client, projectId } = await connectedWithSession();
    await client.callTool({ name: "log_time", arguments: { projectId, date: today(), duration: "1:00" } });

    expect(await summary(client, reach)).toMatchObject({ minutes: 60, agentTime: [{ minutes: 4 }] });
    await client.close();
  });
});

describe("agent time over MCP", () => {
  it("is described as insight and never an hour by itself, wherever a tool shows it", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    for (const name of ["list_agent_sessions", "book_agent_session", "get_time_summary"]) {
      expect(tools.find((tool) => tool.name === name)?.description).toContain("Agent time is insight and never an hour by itself");
    }
    await client.close();
  });

  it("is out of reach of the token of a machine", async () => {
    const { cookie } = await signUp();
    const { token } = await finishedSession(cookie, 1);

    const response = await call("/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: "{}" });

    expect(response.status).toBe(401);
  });
});
