import type { ActivityMoment, MomentKind, ReadActivity } from "@huygen/domain";
import { namesCodingAgent } from "./coding-agents";
import { gitHubApi, GitHubRefused, gitHubServer, type GitHubApi } from "./github-api";
import {
  commitDetailsQuery,
  fromEventsQuery,
  memberQuery,
  issueSearchOf,
  issuesQuery,
  pullRequestSearchesOf,
  pullRequestsQuery,
  type CommitDetailsAnswer,
  type FromEventsAnswer,
  type GitHubCommit,
  type GitHubPullRequest,
  type GitHubRepository,
  type GitHubIssueOrPullRequest,
  type IssuesAnswer,
  type MemberAnswer,
  type MergedAs,
  type Nodes,
  type PullRequestsAnswer,
  type PushedHead,
  type NumberReference,
} from "./github-activity-queries";

const eventsPerPage = 100;
const mostEventPages = 3;
const mostNumbersFromEvents = 50;
const mostHeadsFromEvents = 25;
const mostCommits = 500;
const mostIdsPerBatch = 100;
const actionsOfMoments = ["opened", "closed", "merged", "created", "submitted"];

type Member = MemberAnswer["viewer"];

interface GitHubEvent {
  type: string;
  created_at: string;
  repo: { name: string };
  payload: {
    action?: string;
    ref?: string;
    head?: string;
    issue?: { number: number };
    pull_request?: { number: number };
  };
}

interface CommitInRepository extends GitHubCommit {
  repository: GitHubRepository;
}

function nodesOf<Node>(connection: Nodes<Node>): Node[] {
  return (connection?.nodes ?? []).filter((node) => node !== null);
}

function firstPer<Item>(items: Item[], keyOf: (item: Item) => string): Item[] {
  const first = new Map<string, Item>();
  for (const item of items) if (!first.has(keyOf(item))) first.set(keyOf(item), item);
  return [...first.values()];
}

function numberKeyOf(repository: string, number: number) {
  return `${repository}#${number}`;
}

async function eventsOf(gitHub: GitHubApi, login: string, from: Date) {
  const events: GitHubEvent[] = [];
  for (let number = 1; number <= mostEventPages; number += 1) {
    const page = await gitHub.get<GitHubEvent[]>(`/users/${login}/events?per_page=${eventsPerPage}&page=${number}`).catch((error: unknown) => {
      if (error instanceof GitHubRefused) return [];
      throw error;
    });
    const recent = page.filter(({ created_at }) => new Date(created_at) >= from);
    events.push(...recent);
    if (page.length < eventsPerPage || recent.length === 0) break;
  }
  return events.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function numbersIn(events: GitHubEvent[], found: GitHubIssueOrPullRequest[]): NumberReference[] {
  const known = new Set(found.map(({ repository, number }) => numberKeyOf(repository.nameWithOwner, number)));
  const references = events.flatMap(({ repo, payload }) => {
    const number = (payload.pull_request ?? payload.issue)?.number;
    return number === undefined || !payload.action || !actionsOfMoments.includes(payload.action) ? [] : [{ repository: repo.name, number }];
  });
  return firstPer(references, ({ repository, number }) => numberKeyOf(repository, number))
    .filter(({ repository, number }) => !known.has(numberKeyOf(repository, number)))
    .slice(0, mostNumbersFromEvents);
}

function headsIn(events: GitHubEvent[], found: CommitInRepository[]): PushedHead[] {
  const known = new Set(found.map(({ oid }) => oid));
  const pushes = events.flatMap(({ type, repo, payload: { ref, head } }) => (type === "PushEvent" && ref && head ? [{ repository: repo.name, ref, head }] : []));
  const lastOfEachBranch = firstPer(pushes, ({ repository, ref }) => `${repository} ${ref}`);
  return firstPer([...lastOfEachBranch, ...pushes], ({ head }) => head)
    .filter(({ head }) => !known.has(head))
    .slice(0, mostHeadsFromEvents);
}

async function readFromEvents(gitHub: GitHubApi, { login, id }: Member, since: Date, references: NumberReference[], heads: PushedHead[]) {
  if (references.length === 0 && heads.length === 0) return { numbered: [], pushed: [] };
  const answer = await gitHub.query<FromEventsAnswer>(fromEventsQuery(references, heads), {
    ...(references.length > 0 ? { login } : {}),
    ...(heads.length > 0 ? { member: id, since: since.toISOString() } : {}),
  });
  const repositories = Object.values(answer).filter((repository) => repository !== null);
  return {
    numbered: repositories.flatMap((found) => ("issueOrPullRequest" in found ? (found.issueOrPullRequest ?? []) : [])),
    pushed: repositories.flatMap((found) => {
      if (!("object" in found)) return [];
      const { object, ...repository } = found;
      return nodesOf(object?.history).map((commit) => ({ ...commit, repository }));
    }),
  };
}

function isPullRequest(item: GitHubIssueOrPullRequest): item is GitHubPullRequest {
  return item.__typename === "PullRequest";
}

function commitsOf(numbered: GitHubIssueOrPullRequest[]): CommitInRepository[] {
  return numbered.filter(isPullRequest).flatMap(({ repository, commits }) => nodesOf(commits).map(({ commit }) => ({ ...commit, repository })));
}

function momentIn({ nameWithOwner }: GitHubRepository, moment: Omit<ActivityMoment, "source" | "places">): ActivityMoment {
  return { ...moment, source: "github", places: [{ kind: "repository", id: nameWithOwner, name: nameWithOwner }] };
}

function commitIdOf({ repository, authoredDate }: CommitInRepository) {
  const { nameWithOwner } = repository.parent ?? repository;
  return `commit ${nameWithOwner} ${new Date(authoredDate).toISOString()}`;
}

function commitOfMerge({ mergeCommit, headRefOid }: MergedAs) {
  const wasMergedByPushingItsHead = mergeCommit?.oid === headRefOid;
  return mergeCommit && !wasMergedByPushingItsHead ? [mergeCommit.oid] : [];
}

function momentsOfNumbered(item: GitHubIssueOrPullRequest, login: string): ActivityMoment[] {
  const isOwn = (account: { login?: string } | null) => account?.login === login;
  const moment = (kind: MomentKind, createdAt: string, url = item.url) => {
    const at = new Date(createdAt);
    return momentIn(item.repository, { id: `${kind} ${url} ${at.toISOString()}`, kind, at, title: item.title, url, madeWithAgent: false });
  };
  const ownClosings = nodesOf(item.timelineItems).filter(({ actor }) => isOwn(actor));
  const comments = nodesOf(item.comments)
    .filter(({ author }) => isOwn(author))
    .map(({ createdAt, url }) => moment("comment", createdAt, url));
  if (!isPullRequest(item)) {
    return [
      ...(isOwn(item.author) ? [moment("issue_opened", item.createdAt)] : []),
      ...comments,
      ...ownClosings.filter(({ closer }) => closer?.__typename !== "PullRequest").map(({ createdAt }) => moment("issue_closed", createdAt)),
    ];
  }
  const { mergedAt } = item;
  const isPartOfMerge = (closedAt: string) => mergedAt !== null && new Date(closedAt) >= new Date(mergedAt);
  return [
    ...(isOwn(item.author) ? [moment("pull_request_opened", item.createdAt)] : []),
    ...comments,
    ...nodesOf(item.reviews).flatMap(({ author, submittedAt, url }) => (isOwn(author) && submittedAt ? [moment("review", submittedAt, url)] : [])),
    ...ownClosings.flatMap(({ __typename, createdAt }) => {
      if (__typename === "MergedEvent") return [moment("pull_request_merged", createdAt)];
      return isPartOfMerge(createdAt) ? [] : [moment("pull_request_closed", createdAt)];
    }),
  ];
}

async function detailsOf(gitHub: GitHubApi, commits: CommitInRepository[]) {
  if (commits.length === 0) return [];
  const batches = Array.from({ length: Math.ceil(commits.length / mostIdsPerBatch) }, (_, index) =>
    commits.slice(index * mostIdsPerBatch, (index + 1) * mostIdsPerBatch).map(({ id }) => id),
  );
  const answer = await gitHub.query<CommitDetailsAnswer>(commitDetailsQuery(batches), Object.fromEntries(batches.map((ids, index) => [`ids${index}`, ids])));
  return Object.values(answer)
    .flat()
    .filter((details) => details !== null);
}

function latestOf(commits: CommitInRepository[]) {
  return [...commits].sort((a, b) => new Date(b.authoredDate).getTime() - new Date(a.authoredDate).getTime()).slice(0, mostCommits);
}

async function momentsOfCommits(gitHub: GitHubApi, commits: CommitInRepository[], numbered: GitHubIssueOrPullRequest[]): Promise<ActivityMoment[]> {
  const details = await detailsOf(gitHub, commits);
  const detailsByOid = new Map(details.map((found) => [found.oid, found]));
  const pullRequestsOfCommits = details.flatMap(({ associatedPullRequests }) => nodesOf(associatedPullRequests));
  const mergeCommits = new Set([...numbered.filter(isPullRequest), ...pullRequestsOfCommits].flatMap(commitOfMerge));
  return commits.flatMap((commit) => {
    const found = detailsByOid.get(commit.oid);
    if (!found || mergeCommits.has(commit.oid)) return [];
    const logins = nodesOf(found.authors).flatMap(({ user }) => user?.login ?? []);
    return momentIn(commit.repository, {
      id: commitIdOf(commit),
      kind: "commit",
      at: new Date(commit.authoredDate),
      title: found.messageHeadline,
      url: found.url,
      madeWithAgent: namesCodingAgent(found.message, logins),
    });
  });
}

export function gitHubActivityReader(server = gitHubServer): ReadActivity {
  return async (accessToken, { from, to }) => {
    const gitHub = gitHubApi(server, accessToken);
    const isInRange = (at: Date) => at >= from && at < to;
    const { viewer: member } = await gitHub.query<MemberAnswer>(memberQuery);
    const [{ authored, commented, reviewed, involved }, { issues }, events] = await Promise.all([
      gitHub.query<PullRequestsAnswer>(pullRequestsQuery, pullRequestSearchesOf(member.login, from)),
      gitHub.query<IssuesAnswer>(issuesQuery, issueSearchOf(member.login, from)),
      eventsOf(gitHub, member.login, from),
    ]);
    const found = [authored, commented, reviewed, involved, issues].flatMap((search) => nodesOf<GitHubIssueOrPullRequest>(search));
    const fromEvents = await readFromEvents(gitHub, member, from, numbersIn(events, found), headsIn(events, commitsOf(found)));
    const numbered = [...found, ...fromEvents.numbered];
    const ownCommits = firstPer([...commitsOf(numbered), ...fromEvents.pushed], ({ oid }) => oid).filter(
      ({ author, authoredDate }) => author?.user?.login === member.login && isInRange(new Date(authoredDate)),
    );
    const moments = [...numbered.flatMap((item) => momentsOfNumbered(item, member.login)), ...(await momentsOfCommits(gitHub, latestOf(ownCommits), numbered))];
    return firstPer(moments, ({ id }) => id).filter(({ at }) => isInRange(at));
  };
}
