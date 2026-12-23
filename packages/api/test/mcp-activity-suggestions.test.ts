import { ActivityUnavailable, calendarEvent, combinedActivity, fakeCalendar } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { activityFrom, createApi } from "../src/index";
import { readOnlyRefusal } from "../src/mcp";
import { post, send, sharedDatabaseOptions, signUp } from "./api";
import { connect, type Access } from "./mcp-client";

const calendar = fakeCalendar();
const withActivity = createApi({ ...sharedDatabaseOptions, calendar, activity: activityFrom({ ACTIVITY_SOURCE: "fake" }) });

const acme = { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" };
const day = { date: "2026-12-18", timeZone: "Europe/Amsterdam" };

type McpClient = Awaited<ReturnType<typeof connect>>["client"];

interface Listed {
  id: string;
  kind: string;
  start?: string;
  end?: string;
  projectId: string | null;
}

async function projectFor(cookie: string) {
  const client = (await (await post("/v1/clients", acme, cookie)).json()) as { id: string };
  const project = await post("/v1/projects", { clientId: client.id, name: "Website", hourlyRate: { amount: 9550, currency: "EUR" } }, cookie);
  return (await project.json()) as { id: string };
}

async function connectedWithActivity(access: Access = "full") {
  const { cookie, session } = await signUp();
  const project = await projectFor(cookie);
  calendar.connect(session.user.id, [calendarEvent({ title: "Weekly", startsAt: "2026-12-18T10:00:00Z", endsAt: "2026-12-18T11:00:00Z" })]);
  const { client } = await connect(cookie, access, withActivity);
  return { client, project, cookie };
}

async function listed(client: McpClient) {
  const result = await client.callTool({ name: "list_activity_suggestions", arguments: day });
  expect(result.isError).toBeFalsy();
  return (result.structuredContent as { suggestions: Listed[] }).suggestions;
}

function timesOf({ kind, start, end }: Listed) {
  return start ? `${kind} ${start} to ${end}` : kind;
}

function textOf(result: { content?: unknown }) {
  return (result.content as { text: string }[])[0]!.text;
}

describe("list_activity_suggestions", () => {
  it("lists the user's blocks and moment questions of a day and the 7 days before it, with their moments", async () => {
    const { client } = await connectedWithActivity();

    const result = await client.callTool({ name: "list_activity_suggestions", arguments: day });

    expect(result.isError).toBeFalsy();
    const { suggestions, unavailableSources } = result.structuredContent as { suggestions: Listed[]; unavailableSources: string[] };
    expect(unavailableSources).toEqual([]);
    expect(suggestions.map(timesOf)).toEqual([
      "block 13:05 to 13:45",
      "block 09:15 to 10:45",
      "block 12:05 to 12:55",
      "block 15:50 to 16:20",
      "moment_question",
    ]);
    expect(suggestions[2]).toMatchObject({
      note: "Discount codes",
      projectId: null,
      moments: [
        { time: "12:20", kind: "status_change", source: "linear", place: "Northwind shop", title: "Discount codes", url: "https://example.com/activity", madeWithAgent: false },
        { time: "12:55", kind: "comment" },
      ],
    });
    expect(suggestions[4]).toMatchObject({ note: "Login fails on Firefox", moments: [{ time: "21:40", kind: "comment", title: "Login fails on Firefox" }] });
    const text = textOf(result);
    expect(text).toMatch(/^5 activity suggestions from 11 Dec 2026 to 18 Dec 2026:\n/);
    expect(text).toContain(`\n18 Dec 2026, 12:05 to 12:55 (suggestion ${suggestions[2]!.id})\n- 12:20, status change in Northwind shop on Linear: Discount codes\n- 12:55, comment in `);
    expect(text).toContain(`\n18 Dec 2026, how long did this take? (suggestion ${suggestions[4]!.id})\n- 21:40, comment in acme/portal on GitHub: Login fails on Firefox`);
    expect(text).toContain("- 10:05, commit in acme/portal on GitHub: Cover the session with tests, made with an agent\n");
    expect(text).not.toContain("Update the packages");
    await client.close();
  });

  it("is free with read only access", async () => {
    const { client } = await connectedWithActivity("read_only");

    expect(await listed(client)).toHaveLength(5);
    await client.close();
  });

  it("names a source that cannot be reached", async () => {
    const { cookie } = await signUp();
    const failing = createApi({ ...sharedDatabaseOptions, activity: combinedActivity([{ provider: "github", momentsOf: () => Promise.reject(new ActivityUnavailable()) }]) });
    const { client } = await connect(cookie, "full", failing);

    const result = await client.callTool({ name: "list_activity_suggestions", arguments: day });

    expect(result.structuredContent).toEqual({ suggestions: [], sessionMoments: [], unavailableSources: ["github"] });
    expect(textOf(result)).toBe(
      "There are no activity suggestions from 11 Dec 2026 to 18 Dec 2026.\nGitHub could not be reached: its activity is missing, and there are no questions about empty stretches.",
    );
    await client.close();
  });
});

async function withGapQuestions(client: McpClient, projectId: string, taskId?: string) {
  for (const start of ["12:05", "15:50"]) {
    const block = (await listed(client)).find((suggestion) => suggestion.start === start)!;
    const approved = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: block.id, projectId, taskId } });
    expect(approved.isError).toBeFalsy();
  }
  return (await listed(client)).filter(({ kind }) => kind === "gap_question");
}

describe("approve_activity_suggestion", () => {
  it("turns a block as it is into an hour with source activity on the project given", async () => {
    const { client, project } = await connectedWithActivity();
    const [, morning] = await listed(client);

    const result = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: morning!.id, projectId: project.id } });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      note: "Repair the login on Safari, Rename the settings",
      durationMinutes: 90,
      startsAt: "2026-12-18T08:15:00.000Z",
      source: "activity",
      sourceApp: null,
    });
    expect(textOf(result)).toBe("Approved the suggestion: logged 1:30 on Website (Acme) on 18 Dec 2026.");
    expect((await listed(client)).map(({ id }) => id)).not.toContain(morning!.id);
    await client.close();
  });

  it("takes other times and another note", async () => {
    const { client, project } = await connectedWithActivity();
    const noon = (await listed(client))[2]!;

    const result = await client.callTool({
      name: "approve_activity_suggestion",
      arguments: { ...day, suggestionId: noon.id, projectId: project.id, start: "12:00", end: "13:00", note: "Discounts" },
    });

    expect(result.structuredContent).toMatchObject({ note: "Discounts", durationMinutes: 60, startsAt: "2026-12-18T11:00:00.000Z", source: "activity" });
    await client.close();
  });

  it("answers a moment question with a duration, and asks for one without", async () => {
    const { client, project } = await connectedWithActivity();
    const question = (await listed(client)).find(({ kind }) => kind === "moment_question")!;
    const answer = { ...day, suggestionId: question.id, projectId: project.id };

    const unanswered = await client.callTool({ name: "approve_activity_suggestion", arguments: answer });
    expect(unanswered.isError).toBe(true);
    expect((await listed(client)).map(({ id }) => id)).toContain(question.id);

    const answered = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...answer, duration: "0:40" } });
    expect(answered.structuredContent).toMatchObject({ note: "Login fails on Firefox", durationMinutes: 40, startsAt: null, source: "activity" });
    expect(textOf(answered)).toBe("Approved the suggestion: logged 0:40 on Website (Acme) on 18 Dec 2026.");
    await client.close();
  });

  it("answers a gap question with an hour that has the agent as its source", async () => {
    const { client, project } = await connectedWithActivity();
    const [gap] = await withGapQuestions(client, project.id);
    expect(gap).toMatchObject({ start: "12:55", end: "15:50", projectId: project.id });
    const listing = await client.callTool({ name: "list_activity_suggestions", arguments: day });
    expect(textOf(listing)).toContain(`\n18 Dec 2026, 12:55 to 15:50, did you work on this in between? (suggestion ${gap!.id}, project ${project.id})`);

    const result = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: gap!.id, projectId: project.id } });

    expect(result.structuredContent).toMatchObject({ note: null, durationMinutes: 175, startsAt: "2026-12-18T11:55:00.000Z", source: "mcp", sourceApp: "Test Agent" });
    await client.close();
  });

  it("takes a task, and shows the task of a gap question to pass on", async () => {
    const { client, project, cookie } = await connectedWithActivity();
    const task = (await (await post("/v1/tasks", { name: "Development", billable: true }, cookie)).json()) as { id: string };
    await send("PUT", `/v1/projects/${project.id}/tasks`, { taskIds: [task.id] }, cookie);
    const [gap] = await withGapQuestions(client, project.id, task.id);
    const listing = await client.callTool({ name: "list_activity_suggestions", arguments: day });
    expect(textOf(listing)).toContain(`in between? (suggestion ${gap!.id}, project ${project.id}, task ${task.id})`);

    const result = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: gap!.id, projectId: project.id, taskId: task.id } });

    expect(result.structuredContent).toMatchObject({ project: { id: project.id }, task: { id: task.id, name: "Development" } });
    await client.close();
  });

  it("answers a moment question with a start and an end", async () => {
    const { client, project } = await connectedWithActivity();
    const question = (await listed(client)).find(({ kind }) => kind === "moment_question")!;

    const result = await client.callTool({
      name: "approve_activity_suggestion",
      arguments: { ...day, suggestionId: question.id, projectId: project.id, start: "21:00", end: "21:45" },
    });

    expect(result.structuredContent).toMatchObject({ durationMinutes: 45, startsAt: "2026-12-18T20:00:00.000Z", source: "activity" });
    await client.close();
  });

  it("gives the message of the use case when the hour cannot be added, and keeps the suggestion", async () => {
    const { client, project } = await connectedWithActivity();
    const [, morning] = await listed(client);
    const approval = { ...day, suggestionId: morning!.id, projectId: project.id };

    const backwards = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...approval, start: "15:00", end: "14:00" } });
    const duration = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...approval, duration: "1:00" } });

    expect(backwards).toMatchObject({ isError: true, content: [{ type: "text", text: "The end must be later than the start." }] });
    expect(duration).toMatchObject({ isError: true, content: [{ type: "text", text: "This suggestion has times. Give a start and an end to change them." }] });
    expect((await listed(client)).map(({ id }) => id)).toContain(morning!.id);
    await client.close();
  });

  it("is refused with read only access", async () => {
    const { client, project } = await connectedWithActivity("read_only");
    const [, morning] = await listed(client);

    const result = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: morning!.id, projectId: project.id } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: readOnlyRefusal("approve_activity_suggestion") }] });
    await client.close();
  });
});

describe("ignore_activity_suggestion", () => {
  it("keeps a block from being suggested again, and answers that it is gone the second time", async () => {
    const { client } = await connectedWithActivity();
    const [yesterday] = await listed(client);
    const ignoring = { name: "ignore_activity_suggestion", arguments: { ...day, suggestionId: yesterday!.id } };

    const result = await client.callTool(ignoring);
    const again = await client.callTool(ignoring);

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ suggestionId: yesterday!.id });
    expect(textOf(result)).toBe("Ignored the suggestion; it is not suggested again.");
    expect((await listed(client)).map(timesOf)).not.toContain("block 13:05 to 13:45");
    expect(again).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "This is no longer a suggestion. Your activity, hours or calendar may have changed, or it was approved or ignored already." }],
    });
    await client.close();
  });

  it("answers a gap question with no", async () => {
    const { client, project } = await connectedWithActivity();
    const [gap] = await withGapQuestions(client, project.id);

    const result = await client.callTool({ name: "ignore_activity_suggestion", arguments: { ...day, suggestionId: gap!.id } });

    expect(result.isError).toBeFalsy();
    expect((await listed(client)).map(({ kind }) => kind)).not.toContain("gap_question");
    await client.close();
  });

  it("is refused with read only access", async () => {
    const { client } = await connectedWithActivity("read_only");
    const [yesterday] = await listed(client);

    const result = await client.callTool({ name: "ignore_activity_suggestion", arguments: { ...day, suggestionId: yesterday!.id } });

    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: readOnlyRefusal("ignore_activity_suggestion") }] });
    await client.close();
  });
});

describe("the activity tools without a connected source", () => {
  it("answer that nothing is connected", async () => {
    const { cookie } = await signUp();
    const project = await projectFor(cookie);
    const { client } = await connect(cookie);
    const nothingConnected = [{ type: "text", text: "Nothing is connected that Huygen can suggest hours from your activity with." }];

    const listing = await client.callTool({ name: "list_activity_suggestions", arguments: day });
    const approved = await client.callTool({ name: "approve_activity_suggestion", arguments: { ...day, suggestionId: "any", projectId: project.id } });
    const ignored = await client.callTool({ name: "ignore_activity_suggestion", arguments: { ...day, suggestionId: "any" } });

    expect(listing).toMatchObject({ isError: true, content: nothingConnected });
    expect(approved).toMatchObject({ isError: true, content: nothingConnected });
    expect(ignored).toMatchObject({ isError: true, content: nothingConnected });
    await client.close();
  });
});
