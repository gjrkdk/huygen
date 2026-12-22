import { ActivityAccessRefused, ActivityUnavailable, type ActivityMoment } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { gitHubActivityReader } from "../src/github-activity";
import recorded from "./recorded-github-activity.json";

const baseUrl = "https://github.example";
const range = { from: new Date("2026-12-13T17:00:00Z"), to: new Date("2026-12-22T05:00:00Z") };
const member = { login: "gjrkdk", id: "U_member" };
const { authored310, mergedForAnApp208, closedUnmerged197 } = recorded.pullRequests;
const { closedByHand284, closedByPullRequest243 } = recorded.issues;

type Numbered = object & { number: number; repository: { nameWithOwner: string } };
type Commit = (typeof recorded.historyOfMain)[number];
type Details = (typeof recorded.commitDetails)[number];

interface Activity {
  authored?: Numbered[];
  commented?: Numbered[];
  reviewed?: Numbered[];
  involved?: Numbered[];
  issues?: Numbered[];
  events?: object[] | (() => Response | Promise<Response>);
  foundByNumber?: Numbered[];
  histories?: Record<string, { repository: string; parent?: string; commits: Commit[] }>;
  commits?: Details[];
  answers?: Record<string, () => Response | Promise<Response>>;
}

function notFound(alias: string) {
  return { type: "NOT_FOUND", path: [alias], locations: [{ line: 3, column: 2 }], message: "Could not resolve to a Repository" };
}

function fromEvents(query: string, { foundByNumber = [], histories = {} }: Activity) {
  const aliases = [...query.matchAll(/(\w+): repository\(owner: "([^"]+)", name: "([^"]+)"\) \{ .*?(?:issueOrPullRequest\(number: (\d+)\)|object\(oid: "(\w+)"\))/g)];
  const data: Record<string, unknown> = {};
  const errors: object[] = [];
  for (const [, alias, owner, name, number, head] of aliases) {
    const found = foundByNumber.find(({ repository, number: known }) => repository.nameWithOwner === `${owner}/${name}` && known === Number(number));
    const history = head && histories[head];
    data[alias!] = null;
    if (found) data[alias!] = { issueOrPullRequest: found };
    else if (history) data[alias!] = { nameWithOwner: history.repository, parent: history.parent ? { nameWithOwner: history.parent } : null, object: { history: { nodes: history.commits } } };
    else errors.push(notFound(alias!));
  }
  return { data, ...(errors.length > 0 ? { errors } : {}) };
}

function gitHubWith(activity: Activity) {
  const asked: { name: string; url: URL; authorization: string | null; query: string; variables: Record<string, unknown> }[] = [];
  const nodeIdOf = ({ repository, number }: Numbered) => `${repository.nameWithOwner}#${number}`;
  const nodes = (numbered: Numbered[] = []) => ({ nodes: numbered.map((item) => item && { id: nodeIdOf(item) }) });

  function answer(name: string, query: string, variables: Record<string, unknown>) {
    if (name === "Member") return { data: { viewer: member } };
    if (name === "PullRequests") {
      const { authored, commented, reviewed, involved } = activity;
      return { data: { authored: nodes(authored), commented: nodes(commented), reviewed: nodes(reviewed), involved: nodes(involved) } };
    }
    if (name === "Issues") return { data: { issues: nodes(activity.issues) } };
    if (name === "NumbersFromEvents" || name === "HeadsFromEvents") return fromEvents(query, activity);
    const ids = variables.ids as string[];
    if (ids.length > 100) return { errors: [{ type: "ARGUMENT_LIMIT", message: "You may not provide more than 100 node ids" }] };
    const { authored = [], commented = [], reviewed = [], involved = [], issues = [] } = activity;
    const numbered = { WholePullRequests: [...authored, ...commented, ...reviewed], InvolvedPullRequests: involved, WholeIssues: issues }[name];
    const known = numbered
      ? new Map(numbered.filter((item) => item !== null).map((item) => [nodeIdOf(item), item]))
      : new Map([...recorded.commitDetails, ...(activity.commits ?? [])].map((found) => [idOf(found.oid), found]));
    return { data: { nodes: ids.map((id) => known.get(id) ?? null) } };
  }

  const fetchImplementation = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const { query = "", variables = {} } = init.body ? (JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> }) : {};
    const name = /^\s*query (\w+)/.exec(query)?.[1] ?? "Events";
    asked.push({ name, url, authorization: new Headers(init.headers).get("authorization"), query, variables });
    const instead = activity.answers?.[name];
    if (instead) return instead();
    if (name !== "Events") return Response.json(answer(name, query, variables));
    if (typeof activity.events === "function") return activity.events();
    const page = Number(url.searchParams.get("page"));
    return Response.json((activity.events ?? []).slice((page - 1) * 100, page * 100));
  }) as typeof fetch;

  return { read: () => gitHubActivityReader({ fetch: fetchImplementation, baseUrl })("ghu_token", range), asked };
}

function idOf(oid: string) {
  const everyCommit = [...authored310.commits.nodes, ...mergedForAnApp208.commits.nodes].map(({ commit }) => commit);
  return [...everyCommit, ...recorded.historyOfMain].find((commit) => commit.oid === oid)?.id ?? `id-${oid}`;
}

function commit(oid: string, authoredDate: string, login: string | null = member.login): Commit {
  return { id: `id-${oid}`, oid, authoredDate, author: { user: login ? { login } : null } } as Commit;
}

function details(oid: string, changes: Partial<Details> = {}): Details {
  return {
    oid,
    messageHeadline: `Commit ${oid}`,
    message: `Commit ${oid}`,
    url: `https://github.com/gjrkdk/huygen/commit/${oid}`,
    authors: { nodes: [{ user: { login: member.login } }] },
    associatedPullRequests: { nodes: [] },
    parents: { totalCount: 1 },
    ...changes,
  };
}

function push(head: string, changes: { ref?: string; repository?: string; created_at?: string } = {}) {
  const { ref = "refs/heads/feature", repository = "gjrkdk/huygen", created_at = "2026-12-21T12:00:00Z" } = changes;
  return { type: "PushEvent", created_at, repo: { id: 1, name: repository }, payload: { repository_id: 1, push_id: 1, ref, head, before: "0".repeat(40) } };
}

function pullRequestWith(commits: Commit[], changes: object = {}) {
  return { ...authored310, commits: { nodes: commits.map((single) => ({ commit: single })) }, ...changes };
}

function shown(moments: ActivityMoment[]) {
  return moments.map(({ kind, at }) => `${at.toISOString().slice(0, 19)}Z ${kind}`).sort();
}

function commitsAmong(moments: ActivityMoment[]) {
  return moments.filter(({ kind }) => kind === "commit");
}

describe("the member's moments at GitHub", () => {
  it("are the commits, the opening and the merge of a recorded pull request, without its merge of main, its squash commit or the close after the merge", async () => {
    const { read } = gitHubWith({ authored: [authored310], events: [push("15051fe55bd29200ef7fed3bc249ffd373850a85", { ref: "refs/heads/main" })], histories: { "15051fe55bd29200ef7fed3bc249ffd373850a85": { repository: "gjrkdk/huygen", commits: recorded.historyOfMain } } });

    const moments = await read();

    expect(shown(moments)).toEqual([
      "2026-12-21T20:58:25Z commit",
      "2026-12-21T20:58:29Z pull_request_opened",
      "2026-12-21T21:06:28Z commit",
      "2026-12-21T21:55:01Z pull_request_merged",
    ]);
    expect(moments.find(({ at }) => at.toISOString() === "2026-12-21T20:58:25.000Z")).toEqual({
      id: "commit gjrkdk/huygen 2026-12-21T20:58:25.000Z",
      source: "github",
      kind: "commit",
      at: new Date("2026-12-21T20:58:25Z"),
      places: [{ kind: "repository", id: "gjrkdk/huygen", name: "gjrkdk/huygen" }],
      title: "Add research on turning developer activity into time suggestions",
      url: "https://github.com/gjrkdk/huygen/commit/2fcee8b2ebc457626a50c024ef436361b131c044",
      madeWithAgent: true,
    });
  });

  it("leave out the commits and comments of the app that opened a recorded pull request", async () => {
    expect(shown(await gitHubWith({ commented: [mergedForAnApp208] }).read())).toEqual([
      "2026-12-16T08:45:34Z commit",
      "2026-12-16T08:45:42Z comment",
      "2026-12-16T08:56:40Z pull_request_merged",
    ]);
  });

  it("have the close of a pull request that was not merged", async () => {
    expect(shown(await gitHubWith({ involved: [closedUnmerged197] }).read())).toContain("2026-12-15T19:01:46Z pull_request_closed");
  });

  it("have an earlier close of a pull request that was merged after all", async () => {
    const closing = (__typename: string, createdAt: string) => ({ __typename, actor: { login: member.login }, createdAt });
    const reopened = {
      ...authored310,
      timelineItems: { nodes: [closing("ClosedEvent", "2026-12-21T21:10:00Z"), closing("MergedEvent", "2026-12-21T21:55:01Z"), closing("ClosedEvent", "2026-12-21T21:55:02Z")] },
    };

    const closings = (await gitHubWith({ involved: [{ ...reopened, commits: undefined } as Numbered] }).read()).filter(({ kind }) => /merged|closed/.test(kind));

    expect(shown(closings)).toEqual(["2026-12-21T21:10:00Z pull_request_closed", "2026-12-21T21:55:01Z pull_request_merged"]);
  });

  it("have the issues the member opened, commented on and closed, and not a close that came with a merge", async () => {
    expect(shown(await gitHubWith({ issues: [closedByHand284, closedByPullRequest243] }).read())).toEqual([
      "2026-12-17T10:17:06Z issue_opened",
      "2026-12-19T15:57:50Z issue_opened",
      "2026-12-21T13:24:05Z comment",
      "2026-12-21T13:24:06Z issue_closed",
    ]);
  });

  it("have an issue the member closed with a commit of their own", async () => {
    const closing = { __typename: "ClosedEvent", actor: { login: member.login }, createdAt: "2026-12-17T14:56:15Z", closer: { __typename: "Commit" } };
    const closedByCommit = { ...closedByPullRequest243, timelineItems: { nodes: [closing] } };

    expect(shown(await gitHubWith({ issues: [closedByCommit] }).read())).toContain("2026-12-17T14:56:15Z issue_closed");
  });

  it("have the reviews the member submitted, without those of others or not submitted yet", async () => {
    const review = (login: string, submittedAt: string | null, id: number) => ({ author: { login }, submittedAt, url: `${mergedForAnApp208.url}#pullrequestreview-${id}` });
    const reviewed = { ...mergedForAnApp208, reviews: { nodes: [review(member.login, "2026-12-16T08:30:00Z", 1), review("ada", "2026-12-16T08:31:00Z", 2), review(member.login, null, 3)] } };

    const reviews = (await gitHubWith({ reviewed: [reviewed] }).read()).filter(({ kind }) => kind === "review");

    expect(reviews).toEqual([expect.objectContaining({ at: new Date("2026-12-16T08:30:00Z"), title: "Import a CSV with a column mapping", url: `${mergedForAnApp208.url}#pullrequestreview-1` })]);
  });

  it("are only those in the range asked", async () => {
    const outside = pullRequestWith([commit("a1", "2026-12-13T16:59:59Z"), commit("a2", "2026-12-13T17:00:00Z"), commit("a3", "2026-12-22T05:00:00Z")]);

    expect(shown(commitsAmong(await gitHubWith({ authored: [outside], commits: ["a1", "a2", "a3"].map((oid) => details(oid)) }).read()))).toEqual(["2026-12-13T17:00:00Z commit"]);
  });
});

describe("the member's commits", () => {
  it("count once when rebased, and keep their id", async () => {
    const pushed = (head: string) =>
      gitHubWith({ events: [push(head)], histories: { [head]: { repository: "gjrkdk/huygen", commits: [commit(head, "2026-12-21T10:00:00Z")] } }, commits: [details("b1"), details("b2")] });
    const both = gitHubWith({
      authored: [pullRequestWith([commit("b1", "2026-12-21T10:00:00Z")])],
      events: [push("b2")],
      histories: { b2: { repository: "gjrkdk/huygen", commits: [commit("b2", "2026-12-21T10:00:00Z")] } },
      commits: [details("b1"), details("b2")],
    });

    const [before] = commitsAmong(await pushed("b1").read());
    const [after] = commitsAmong(await pushed("b2").read());

    expect(after!.id).toBe(before!.id);
    expect(commitsAmong(await both.read()).map(({ id }) => id)).toEqual([before!.id]);
  });

  it("are read once from the pushes to a branch without a pull request", async () => {
    const { read, asked } = gitHubWith({
      events: [push("c1", { created_at: "2026-12-21T10:00:00Z" }), push("c2", { created_at: "2026-12-21T11:00:00Z" })],
      histories: { c2: { repository: "gjrkdk/huygen", commits: [commit("c2", "2026-12-21T10:55:00Z"), commit("c1", "2026-12-21T09:55:00Z")] } },
      commits: [details("c1"), details("c2")],
    });

    expect(shown(await read())).toEqual(["2026-12-21T09:55:00Z commit", "2026-12-21T10:55:00Z commit"]);
    expect(asked.find(({ name }) => name === "HeadsFromEvents")!.variables).toEqual({ member: member.id, since: range.from.toISOString() });
  });

  it("are also read from a push that a later force push replaced", async () => {
    const { read } = gitHubWith({
      events: [push("c1", { created_at: "2026-12-21T10:00:00Z" }), push("c2", { created_at: "2026-12-21T11:00:00Z" })],
      histories: {
        c1: { repository: "gjrkdk/huygen", commits: [commit("c1", "2026-12-21T09:55:00Z")] },
        c2: { repository: "gjrkdk/huygen", commits: [commit("c2", "2026-12-21T10:55:00Z")] },
      },
      commits: [details("c1"), details("c2")],
    });

    expect(shown(await read())).toEqual(["2026-12-21T09:55:00Z commit", "2026-12-21T10:55:00Z commit"]);
  });

  it("keep their id when a commit pushed to a fork gets a pull request, and count once when rebased there", async () => {
    const pushed = { events: [push("d2", { repository: "gjrkdk/portal" })], histories: { d2: { repository: "gjrkdk/portal", parent: "acme/portal", commits: [commit("d2", "2026-12-21T10:00:00Z")] } }, commits: [details("d1"), details("d2")] };
    const pullRequest = pullRequestWith([commit("d1", "2026-12-21T10:00:00Z")], { repository: { nameWithOwner: "acme/portal", parent: null } });

    const [before] = commitsAmong(await gitHubWith(pushed).read());
    const after = commitsAmong(await gitHubWith({ ...pushed, authored: [pullRequest] }).read());

    expect(before!.places[0].name).toBe("gjrkdk/portal");
    expect(after.map(({ id, places }) => [id, places[0].name])).toEqual([[before!.id, "acme/portal"]]);
  });

  it("have the last commit of a pull request that was merged by pushing it, which GitHub names as its merge commit", async () => {
    const head = commit("e9", "2026-12-21T10:00:00Z");
    const merged = { headRefOid: "e9", mergeCommit: { oid: "e9" } };

    const { read } = gitHubWith({ authored: [pullRequestWith([head], merged)], commits: [details("e9", { associatedPullRequests: { nodes: [merged] } })] });

    expect(commitsAmong(await read())).toHaveLength(1);
  });

  it("belong to the repository of the pull request when they were pushed to a fork", async () => {
    const shared = commit("d1", "2026-12-21T10:00:00Z");
    const { read } = gitHubWith({
      authored: [pullRequestWith([shared], { repository: { nameWithOwner: "acme/portal" } })],
      events: [push("d2", { repository: "gjrkdk/portal" })],
      histories: { d2: { repository: "gjrkdk/portal", commits: [commit("d2", "2026-12-21T11:00:00Z"), shared] } },
      commits: [details("d1"), details("d2")],
    });

    expect(commitsAmong(await read()).map(({ places }) => places[0].name)).toEqual(["gjrkdk/portal", "acme/portal"]);
  });

  it("count once when a pull request was merged by rebasing it, also in the history of main", async () => {
    const [first, last] = [commit("r1", "2026-12-21T10:00:00Z"), commit("r2", "2026-12-21T10:30:00Z")];
    const merged = { headRefOid: "r2", mergeCommit: { oid: "s2" } };
    const { read } = gitHubWith({
      authored: [pullRequestWith([first, last], merged)],
      events: [push("s2", { ref: "refs/heads/main" })],
      histories: { s2: { repository: "gjrkdk/huygen", commits: [commit("s2", "2026-12-21T10:30:00Z"), commit("s1", "2026-12-21T10:00:00Z")] } },
      commits: ["r1", "r2", "s1", "s2"].map((oid) => details(oid)),
    });

    expect(commitsAmong(await read()).map(({ title }) => title)).toEqual(["Commit r2", "Commit r1"]);
  });

  it("are not the squash commit of a pull request that no search found", async () => {
    const head = recorded.historyOfMain[0]!;
    const { read } = gitHubWith({ events: [push(head.oid)], histories: { [head.oid]: { repository: "gjrkdk/huygen", commits: [head] } } });

    expect(await read()).toEqual([]);
  });

  it("are not the merges of another branch into theirs, in a pull request or pushed without one", async () => {
    const { read } = gitHubWith({
      authored: [pullRequestWith([commit("m1", "2026-12-21T21:50:00Z"), commit("own1", "2026-12-21T21:55:00Z")])],
      events: [push("m2")],
      histories: { m2: { repository: "gjrkdk/huygen", commits: [commit("m2", "2026-12-21T22:01:00Z"), commit("own2", "2026-12-21T21:58:00Z")] } },
      commits: [
        details("m1", { messageHeadline: "Merge branch 'main' into feature", parents: { totalCount: 2 } }),
        details("own1"),
        details("m2", { messageHeadline: "Merge remote-tracking branch 'origin/main' into feature", parents: { totalCount: 2 } }),
        details("own2"),
      ],
    });

    expect(commitsAmong(await read()).map(({ title }) => title)).toEqual(["Commit own2", "Commit own1"]);
  });

  it("are not those of others, a bot or an unknown author", async () => {
    const others = pullRequestWith([commit("e1", "2026-12-21T10:00:00Z", "ada"), commit("e2", "2026-12-21T10:01:00Z", "gjrkdk-factory[bot]"), commit("e3", "2026-12-21T10:02:00Z", null)]);

    expect(commitsAmong(await gitHubWith({ authored: [others] }).read())).toEqual([]);
  });

  it.each([
    ["a trailer of Claude Code", { message: "Fix\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>" }, true],
    ["a trailer of Codex", { message: "Fix\n\nCo-authored-by: Codex <noreply@openai.com>" }, true],
    ["a trailer of Cursor", { message: "Fix\n\nMade with Cursor" }, true],
    ["the account of an agent among the authors", { authors: { nodes: [{ user: { login: member.login } }, { user: { login: "Copilot" } }] } }, true],
    ["a colleague as co-author", { message: "Fix\n\nCo-authored-by: Claude Monet <claude@example.com>", authors: { nodes: [{ user: { login: member.login } }, { user: { login: "monet" } }] } }, false],
    ["an agent in its text only", { message: "Explain Claude and Codex in the docs" }, false],
  ])("with %s are marked as made with an agent, or not", async (_, changes, madeWithAgent) => {
    const { read } = gitHubWith({ authored: [pullRequestWith([commit("f1", "2026-12-21T10:00:00Z")])], commits: [details("f1", changes)] });

    expect(commitsAmong(await read())).toEqual([expect.objectContaining({ madeWithAgent })]);
  });
});

describe("the requests to GitHub", () => {
  it("narrow every search to the member and to what changed, and name what they look for", async () => {
    const { read, asked } = gitHubWith({});

    await read();

    const changed = "updated:>=2026-12-13T17:00:00Z sort:updated-desc";
    expect(asked.map(({ name }) => name)).toEqual(["Member", "PullRequests", "Issues", "Events", "Events", "Events"]);
    expect(asked[1]!.variables).toEqual({
      authored: `is:pr author:gjrkdk ${changed}`,
      commented: `is:pr commenter:gjrkdk -author:gjrkdk ${changed}`,
      reviewed: `is:pr reviewed-by:gjrkdk -author:gjrkdk -commenter:gjrkdk ${changed}`,
      involved: `is:pr involves:gjrkdk -author:gjrkdk -commenter:gjrkdk ${changed}`,
    });
    expect(asked[2]!.variables).toEqual({ issues: `is:issue involves:gjrkdk ${changed}` });
    expect(asked[3]!.url.pathname).toBe("/users/gjrkdk/events");
    expect(new Set(asked.map(({ authorization }) => authorization))).toEqual(new Set(["Bearer ghu_token"]));
  });

  it("ask once per kind of work for a member whose events fill three pages", async () => {
    const events = Array.from({ length: 300 }, (_, index) => push(`a${index}`, { ref: `refs/heads/branch-${index}` }));

    const { read, asked } = gitHubWith({ authored: [authored310], events });

    await read();
    expect(asked.map(({ name }) => name)).toEqual(["Member", "PullRequests", "Issues", "Events", "Events", "Events", "WholePullRequests", "HeadsFromEvents", "CommitDetails"]);
  });

  function manyCommits(count: number) {
    const latest = new Date("2026-12-21T12:00:00Z").getTime();
    const commits = Array.from({ length: count }, (_, index) => commit(`many${index}`, new Date(latest - index * 60_000).toISOString()));
    const authored = Array.from({ length: Math.ceil(count / 100) }, (_, index) => pullRequestWith(commits.slice(index * 100, (index + 1) * 100), { number: 1000 + index })).reverse();
    return { authored, commits: commits.map(({ oid }) => details(oid)) };
  }

  it("do not wait for each other when they are independent", async () => {
    const waiting: (() => void)[] = [];
    const answeredTogether = (count: number, answer: object) => () =>
      new Promise<Response>((resolve) => {
        waiting.push(() => resolve(Response.json(answer)));
        if (waiting.length === count) waiting.splice(0).forEach((release) => release());
      });
    const { read, asked } = gitHubWith({ ...manyCommits(60), events: answeredTogether(3, []), answers: { CommitDetails: answeredTogether(3, { data: { nodes: [] } }) } });

    await read();

    expect(asked.filter(({ name }) => name === "Events")).toHaveLength(3);
    expect(asked.filter(({ name }) => name === "CommitDetails")).toHaveLength(3);
  });

  it("ask for the details of commits 25 at a time", async () => {
    const { read, asked } = gitHubWith(manyCommits(250));

    expect(commitsAmong(await read())).toHaveLength(250);
    expect(asked.filter(({ name }) => name === "CommitDetails").map(({ variables }) => (variables.ids as string[]).length)).toEqual(Array(10).fill(25));
  });

  it("stay within 28 for a member with 620 commits, of which the latest 500 count", async () => {
    const events = Array.from({ length: 300 }, (_, index) => push(`a${index}`, { ref: `refs/heads/branch-${index}` }));
    const { read, asked } = gitHubWith({ ...manyCommits(620), events });

    const titles = commitsAmong(await read()).map(({ title }) => title);

    expect(asked).toHaveLength(28);
    expect(new Set(titles)).toEqual(new Set(Array.from({ length: 500 }, (_, index) => `Commit many${index}`)));
  });

  function lookedUp(query: string, field: RegExp) {
    return [...query.matchAll(field)].map(([, value]) => value);
  }

  it("look up at most 25 pushes, the last of each branch before older ones", async () => {
    const minutesAgo = (minutes: number) => new Date(new Date("2026-12-21T12:00:00Z").getTime() - minutes * 60_000).toISOString();
    const busyBranch = Array.from({ length: 30 }, (_, index) => push(`b${index}`, { ref: "refs/heads/busy", created_at: minutesAgo(index) }));
    const quietBranches = Array.from({ length: 10 }, (_, index) => push(`c${index}`, { ref: `refs/heads/quiet-${index}`, created_at: minutesAgo(100 + index) }));
    const { read, asked } = gitHubWith({ events: [...quietBranches, ...busyBranch].reverse() });

    await read();

    const heads = lookedUp(asked.find(({ name }) => name === "HeadsFromEvents")!.query, /object\(oid: "(\w+)"\)/g);
    expect(heads).toEqual(["b0", ...quietBranches.map(({ payload }) => payload.head), ...busyBranch.slice(1, 15).map(({ payload }) => payload.head)]);
    expect(heads).toHaveLength(25);
  });

  it("look up at most 50 pull requests and issues that only the events know, the latest first", async () => {
    const latest = new Date("2026-12-21T12:00:00Z").getTime();
    const events = Array.from({ length: 60 }, (_, index) => ({
      ...recorded.mergedEvent,
      created_at: new Date(latest - index * 60_000).toISOString(),
      payload: { action: "closed", ...(index % 2 === 0 ? { issue: { number: index + 1 } } : { pull_request: { number: index + 1 } }) },
    })).reverse();
    const { read, asked } = gitHubWith({ events });

    await read();

    const lookups = asked.filter(({ name }) => name === "NumbersFromEvents");
    const looked = lookups.flatMap(({ query }) => lookedUp(query, /issueOrPullRequest\(number: (\d+)\)/g));
    expect(looked).toEqual(Array.from({ length: 50 }, (_, index) => String(index + 1)));
  });

  it("look up a pull request that only the events know, such as one merged for someone else", async () => {
    const { read, asked } = gitHubWith({ events: [{ ...recorded.mergedEvent, payload: { action: "merged", pull_request: { number: 208 } } }], foundByNumber: [mergedForAnApp208] });

    expect(shown(await read())).toContain("2026-12-16T08:56:40Z pull_request_merged");
    expect(asked.find(({ name }) => name === "NumbersFromEvents")!.variables).toEqual({ login: "gjrkdk" });
  });

  it("do not look up again what a search found", async () => {
    const { read, asked } = gitHubWith({ authored: [authored310], events: [recorded.mergedEvent] });

    await read();

    expect(asked.map(({ name }) => name)).not.toContain("NumbersFromEvents");
  });
});

describe("GitHub answering in part", () => {
  it("leaves out a repository the token cannot read, and keeps the rest", async () => {
    const { read } = gitHubWith({
      events: [push("aa", { repository: "gjrkdk/gone" }), push("bb")],
      histories: { bb: { repository: "gjrkdk/huygen", commits: [commit("bb", "2026-12-21T10:00:00Z")] } },
      commits: [details("bb")],
    });

    expect(shown(await read())).toEqual(["2026-12-21T10:00:00Z commit"]);
  });

  it.each([403, 404, 422])("goes on without the events feed when that is refused with %s", async (status) => {
    const { read } = gitHubWith({ authored: [authored310], events: () => Response.json({ message: "Resource not accessible by integration" }, { status }) });

    expect(await read()).toHaveLength(4);
  });

  it("skips a node GitHub leaves empty", async () => {
    const { read } = gitHubWith({ authored: [null as unknown as Numbered, authored310] });

    expect(await read()).toHaveLength(4);
  });
});

describe("GitHub failing", () => {
  const rateLimited = { "x-ratelimit-remaining": "0" };

  it.each<[string, Activity]>([
    ["cannot be reached", { answers: { Member: () => Promise.reject(new TypeError("fetch failed")) } }],
    ["times out on a search", { answers: { PullRequests: () => Response.json({ message: "We couldn't respond to your request in time" }, { status: 502 }) } }],
    ["answers something else than JSON", { answers: { Issues: () => new Response("<html>") } }],
    ["has no points left", { answers: { PullRequests: () => Response.json({ errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }, { headers: rateLimited }) } }],
    ["answers in part because of its own failure", { answers: { Issues: () => Response.json({ data: { issues: { nodes: [] } }, errors: [{ message: "Something went wrong while executing your query." }] }) } }],
    ["refuses the events feed for asking too much", { events: () => Response.json({ message: "API rate limit exceeded" }, { status: 403, headers: rateLimited }) }],
    ["fails on the events feed", { events: () => Response.json({ message: "Server Error" }, { status: 500 }) }],
  ])("is unavailable when it %s", async (_, activity) => {
    await expect(gitHubWith(activity).read()).rejects.toThrow(ActivityUnavailable);
  });

  it("refuses access with a token it no longer accepts", async () => {
    const { read } = gitHubWith({ answers: { Member: () => Response.json({ message: "Bad credentials", status: "401" }, { status: 401 }) } });

    await expect(read()).rejects.toThrow(ActivityAccessRefused);
  });
});
