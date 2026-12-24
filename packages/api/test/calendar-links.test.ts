import { createDatabase } from "@huygen/domain";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { calendarLinksFrom } from "../src/calendar-configuration";
import { createApi } from "../src/index";
import { get, joined, send, sharedDatabaseOptions, signUp } from "./api";
import { connect } from "./mcp-client";

const api = createApi({ ...sharedDatabaseOptions, readCalendarLink: calendarLinksFrom({ CALENDAR_LINKS: "fake" })! });
const apiThatReadsForReal = createApi(sharedDatabaseOptions);
const database = createDatabase(inject("databaseUrl"));
afterAll(() => database.$client.end());
afterEach(() => vi.restoreAllMocks());

interface CalendarLink {
  id: string;
  name: string;
  host: string;
  lastCharacters: string;
  addedAt: string;
  stoppedWorkingAt: string | null;
}

const address = "https://p01-caldav.icloud.com/published/2/secret-token-9xQz";

function add(cookie: string | undefined, given: unknown = address, through: Pick<typeof api, "request"> = api) {
  return through.request("/v1/profile/calendar-links", {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ address: given }),
  });
}

async function added(cookie: string, given = address) {
  const response = await add(cookie, given);
  expect(response.status).toBe(201);
  return (await response.json()) as CalendarLink;
}

async function listed(cookie: string) {
  const response = await get("/v1/profile/calendar-links", { cookie });
  expect(response.status).toBe(200);
  return ((await response.json()) as { links: CalendarLink[] }).links;
}

function remove(cookie: string, id: string) {
  return send("DELETE", `/v1/profile/calendar-links/${id}`, undefined, cookie);
}

function auditOf(workspaceId: string) {
  return database.$client.begin(async (sql) => {
    await sql`select set_config('huygen.workspace_id', ${workspaceId}, true)`;
    return sql`select * from audit_records`;
  });
}

describe("the calendar links on a profile", () => {
  it("are added with an address that no answer gives back, listed and removed", async () => {
    const { cookie } = await signUp();

    const link = await added(cookie, address.replace("https", "webcal"));

    expect(link).toEqual({ id: expect.any(String), name: "Work", host: "p01-caldav.icloud.com", lastCharacters: "9xQz", addedAt: expect.any(String), stoppedWorkingAt: null });
    expect(await listed(cookie)).toEqual([link]);

    expect((await remove(cookie, link.id)).status).toBe(204);
    expect(await listed(cookie)).toEqual([]);
    expect((await remove(cookie, link.id)).status).toBe(404);
  });

  it.each([
    ["http://calendar.example/work.ics", "not_https", "Huygen only reads links that start with https:// or webcal://."],
    ["https://127.0.0.1/work.ics", "not_public", "Huygen does not read links to a private network."],
    ["my calendar", "invalid_address", "This is not a link. Paste the whole link of your calendar."],
  ])("are read without any provider set up, and %s is refused as %s", async (given, reason, message) => {
    const { cookie } = await signUp();

    const response = await add(cookie, given, apiThatReadsForReal);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Some fields are not filled in correctly.", fields: { address: message }, reason });
  });

  it("are refused when the text only looks like a calendar", async () => {
    const { cookie } = await signUp();
    const broken = createApi({ ...sharedDatabaseOptions, readCalendarLink: async () => ({ outcome: "calendar", text: "BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR" }) });

    expect(await (await add(cookie, address, broken)).json()).toMatchObject({ reason: "not_a_calendar" });
  });

  it("take their name from a calendar with an event that cannot be read", async () => {
    const { cookie } = await signUp();
    const text = ["BEGIN:VCALENDAR", "X-WR-CALNAME:Projects", "BEGIN:VEVENT", "UID:a", "RRULE:FREQ=FOO", "END:VEVENT", "END:VCALENDAR"].join("\n");
    const damaged = createApi({ ...sharedDatabaseOptions, readCalendarLink: async () => ({ outcome: "calendar", text }) });

    const response = await add(cookie, address, damaged);

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ name: "Projects" });
  });

  it("are refused when added twice, and without an address", async () => {
    const { cookie } = await signUp();
    await added(cookie);

    expect(await (await add(cookie)).json()).toMatchObject({ fields: { address: "You added this link before." }, reason: "already_added" });
    const without = await add(cookie, null);
    expect(without.status).toBe(422);
    expect(await without.json()).toMatchObject({ fields: { address: "Paste the link of a calendar." } });
  });

  it("can be tried 20 times an hour by each user", async () => {
    const [ada, grace] = [await signUp(), await signUp()];
    for (let attempt = 1; attempt <= 20; attempt++) expect((await add(ada.cookie, "my calendar")).status).toBe(422);

    const refused = await add(ada.cookie);

    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toEqual({ error: "You tried to add a calendar link too often. Try again later." });
    expect((await add(grace.cookie)).status).toBe(201);
  });

  it("are out of reach of everyone else, the owner of the workspace included", async () => {
    const owner = await signUp();
    const member = await joined(owner.cookie, "member");
    const link = await added(member.cookie);

    expect(await listed(owner.cookie)).toEqual([]);
    expect((await remove(owner.cookie, link.id)).status).toBe(404);
    expect(await listed(member.cookie)).toEqual([link]);
    expect((await get("/v1/profile/calendar-links")).status).toBe(401);
    expect((await add(undefined)).status).toBe(401);
  });

  it("keep their address out of every answer, log and audit record", async () => {
    const written: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...values) => void written.push(...values));
    const { cookie, session } = await signUp();
    const answers = [await add(cookie), await add(cookie), await get("/v1/profile/calendar-links", { cookie }), await get("/v1/profile", { cookie })];
    for (const outcome of [{ outcome: "stopped_working" }, { outcome: "unreachable", reason: "failed" }] as const) {
      answers.push(await add(cookie, `${address}${outcome.outcome}`, createApi({ ...sharedDatabaseOptions, readCalendarLink: async () => outcome })));
    }

    const seen = JSON.stringify([await Promise.all(answers.map((answer) => answer.text())), written.map(String), await auditOf(session.workspaceId)]);

    expect(seen).toContain("9xQz");
    expect(seen).not.toContain("secret-token");
  });

  it("cannot be managed over MCP", async () => {
    const { cookie } = await signUp();
    const { client } = await connect(cookie);

    const { tools } = await client.listTools();

    expect(tools.length).toBeGreaterThan(0);
    expect(tools.map(({ name }) => name).filter((name) => /link/i.test(name))).toEqual([]);
  });
});
