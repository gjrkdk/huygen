import { ActivityAccessRefused, ActivityUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { linearActivityReader } from "../src/linear-activity";
import recorded from "./recorded-linear-activity.json";

const url = "https://linear.example/graphql";
const range = { from: new Date("2026-12-10T17:00:00Z"), to: new Date("2026-12-19T05:00:00Z") };
const { viewer, history } = recorded;
const { inProject, withoutProject } = recorded.issues;
const colleague = { id: "5f0c1b52-8a35-4d0e-9d8c-2f5f4b1f7a02" };
const integration = { id: "b0700000-0000-4000-8000-000000000501" };

interface Activity {
  comments?: object[];
  created?: object[];
  changedPages?: object[][];
}

function comment(id: string, changes: object = {}) {
  return {
    id,
    url: `${inProject.url}#comment-${id}`,
    createdAt: "2026-12-18T11:55:31.000Z",
    user: viewer,
    botActor: null,
    issue: inProject,
    documentContent: null,
    ...changes,
  };
}

function createdIssue(issue: object, changes: object = {}) {
  return { ...issue, createdAt: "2026-12-17T09:05:00.000Z", creator: viewer, botActor: null, ...changes };
}

function changedIssue(issue: object, ...entries: object[]) {
  return { ...issue, history: { nodes: entries } };
}

function linearAnswering(answer: (query: string, variables: Record<string, unknown>) => Response | Promise<Response>) {
  const asked: { url: string; authorization: string | null; query: string; variables: Record<string, unknown> }[] = [];
  const fetchImplementation = (async (input: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
    asked.push({ url: input, authorization: new Headers(init.headers).get("authorization"), query, variables });
    return answer(query, variables);
  }) as typeof fetch;
  return { read: () => linearActivityReader({ fetch: fetchImplementation, url })("lin_oauth_token", range), asked };
}

function linearWith({ comments = [], created = [], changedPages = [[]] }: Activity) {
  return linearAnswering((query, { after }) => {
    if (query.startsWith("query OwnWork")) return Response.json({ data: { viewer, comments: { nodes: comments }, created: { nodes: created } } });
    const page = after ? Number(String(after).replace("cursor-", "")) : 0;
    const pageInfo = { hasNextPage: page + 1 < changedPages.length, endCursor: `cursor-${page + 1}` };
    return Response.json({ data: { viewer, changed: { nodes: changedPages[page] ?? [], pageInfo } } });
  });
}

const webshopThenShop = [
  { kind: "linear_project", id: inProject.project.id, name: "Webshop" },
  { kind: "linear_team", id: inProject.team.id, name: "Shop" },
];

describe("the moments of a member at Linear", () => {
  it("are the status changes they made, at the time Linear recorded them, and not those of someone else or of an integration", async () => {
    const { read } = linearWith({ changedPages: [[changedIssue(inProject, ...Object.values(history))]] });

    expect(await read()).toEqual([
      {
        id: `status_change ${history.startedByMember.id}`,
        source: "linear",
        kind: "status_change",
        at: new Date("2026-12-18T11:20:04.512Z"),
        places: webshopThenShop,
        title: "Discount codes",
        url: inProject.url,
        madeWithAgent: false,
      },
    ]);
  });

  it("are the comments they wrote, also on the description of an issue, and not those outside an issue", async () => {
    const { read } = linearWith({
      comments: [
        comment("on-the-issue"),
        comment("on-the-description", { issue: null, documentContent: { issue: withoutProject } }),
        comment("on-a-project-update", { issue: null }),
        comment("on-a-document", { issue: null, documentContent: { issue: null } }),
        comment("by-a-colleague", { user: colleague }),
        comment("by-an-integration", { botActor: integration }),
      ],
    });

    const moments = await read();

    expect(moments.map(({ id, kind, title }) => [id, kind, title])).toEqual([
      ["comment on-the-issue", "comment", "Discount codes"],
      ["comment on-the-description", "comment", "Rotate the keys"],
    ]);
    expect(moments[0]).toMatchObject({ at: new Date("2026-12-18T11:55:31Z"), url: `${inProject.url}#comment-on-the-issue`, places: webshopThenShop });
  });

  it("are the issues they created, in the team alone when an issue has no project", async () => {
    const { read } = linearWith({
      created: [createdIssue(withoutProject), createdIssue(inProject, { botActor: integration }), createdIssue(inProject, { creator: colleague })],
    });

    expect(await read()).toEqual([
      {
        id: `issue_opened ${withoutProject.id}`,
        source: "linear",
        kind: "issue_opened",
        at: new Date("2026-12-17T09:05:00Z"),
        places: [{ kind: "linear_team", id: withoutProject.team.id, name: "Operations" }],
        title: "Rotate the keys",
        url: withoutProject.url,
        madeWithAgent: false,
      },
    ]);
  });

  it("do not count the first status of an issue apart from creating it", async () => {
    const { read } = linearWith({
      created: [createdIssue(inProject)],
      changedPages: [[changedIssue(inProject, { ...history.startedByMember, fromStateId: null })]],
    });

    expect((await read()).map(({ kind }) => kind)).toEqual(["issue_opened"]);
  });
});

describe("asking Linear for them", () => {
  it("takes two requests with the token of the connection, for the member's own work in the range", async () => {
    const { read, asked } = linearWith({});

    expect(await read()).toEqual([]);

    expect(asked).toHaveLength(2);
    expect(asked.every(({ url: at, authorization }) => at === url && authorization === "Bearer lin_oauth_token")).toBe(true);
    const [own, changed] = asked;
    expect(own!.variables).toEqual({ from: "2026-12-10T17:00:00.000Z", to: "2026-12-19T05:00:00.000Z" });
    expect(changed!.variables).toEqual({ from: "2026-12-10T17:00:00.000Z", after: null });
  });

  it("follows the pages of changed issues, counts an issue seen twice once and stops after four", async () => {
    const entry = (number: number) => ({ ...history.startedByMember, id: `entry-${number}` });
    const pages = [0, 0, 1, 2, 3].map((number) => [changedIssue(inProject, entry(number))]);
    const { read, asked } = linearWith({ changedPages: pages });

    expect((await read()).map(({ id }) => id)).toEqual(["status_change entry-0", "status_change entry-1", "status_change entry-2"]);

    expect(asked.map(({ variables }) => variables.after)).toEqual([undefined, null, "cursor-1", "cursor-2", "cursor-3"]);
  });

  it.each([
    ["the token", () => Response.json({ errors: [{ message: "Authentication required, not authenticated" }] }, { status: 401 })],
    [
      "the token inside a GraphQL answer",
      () => Response.json({ errors: [{ message: "Authentication required", extensions: { type: "authentication error", code: "AUTHENTICATION_ERROR" } }] }, { status: 400 }),
    ],
  ])("is refused when Linear refuses %s", async (_, answer) => {
    await expect(linearAnswering(answer).read()).rejects.toThrow(ActivityAccessRefused);
  });

  it.each([
    ["cannot be reached", () => Promise.reject(new TypeError("fetch failed"))],
    ["fails", () => new Response("Bad gateway", { status: 502 })],
    ["limits the requests", () => Response.json({ errors: [{ message: "Rate limit exceeded", extensions: { code: "RATELIMITED" } }] }, { status: 429 })],
    ["answers only a part", () => Response.json({ data: null, errors: [{ message: "Entity not found", extensions: { code: "INPUT_ERROR" } }] })],
    ["answers something else", () => new Response("<html></html>")],
  ])("is unavailable when Linear %s", async (_, answer) => {
    await expect(linearAnswering(answer).read()).rejects.toThrow(ActivityUnavailable);
  });
});
