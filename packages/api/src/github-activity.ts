import type { ActivityMoment, MomentKind, ReadActivity } from "@huygen/domain";
import { namesCodingAgent } from "./coding-agents";
import { firstPer } from "./first-per";
import { gitHubApi, GitHubRefused, gitHubServer, type GitHubApi } from "./github-api";
import {
  commitDetailsQuery,
  headsFromEventsQuery,
  involvedPullRequestsQuery,
  issueSearchOf,
  issuesQuery,
  memberQuery,
  numbersFromEventsQuery,
  pullRequestSearchesOf,
  pullRequestsQuery,
  wholeIssuesQuery,
  wholePullRequestsQuery,
  type Connection,
  type Found,
  type FromEventsAnswer,
  type GitHubCommit,
  type GitHubCommitDetails,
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
const mostPerRequest = 25;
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

function numberKeyOf(repository: string, number: number) {
  return `${repository}#${number}`;
}

function batchesOf<Item>(items: Item[]) {
  return Array.from({ length: Math.ceil(items.length / mostPerRequest) }, (_, index) => items.slice(index * mostPerRequest, (index + 1) * mostPerRequest));
}

async function nodesById<Node>(gitHub: GitHubApi, query: string, found: Found[], variables: Record<string, unknown> = {}) {
  const answers = await Promise.all(batchesOf(found).map((batch) => gitHub.query<Connection<Node>>(query, { ...variables, ids: batch.map(({ id }) => id) })));
  return answers.flatMap(nodesOf);
}

async function eventsOf(gitHub: GitHubApi, login: string, from: Date) {
  const pages = await Promise.all(
    Array.from({ length: mostEventPages }, (_, index) =>
      gitHub.get<GitHubEvent[]>(`/users/${login}/events?per_page=${eventsPerPage}&page=${index + 1}`).catch((error: unknown) => {
        if (error instanceof GitHubRefused) return [];
        throw error;
      }),
    ),
  );
  return pages
    .flat()
    .filter(({ created_at }) => new Date(created_at) >= from)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

async function pullRequestsOf(gitHub: GitHubApi, login: string, from: Date) {
  const { authored, commented, reviewed, involved } = await gitHub.query<PullRequestsAnswer>(pullRequestsQuery, pullRequestSearchesOf(login, from));
  const [whole, others] = await Promise.all([
    nodesById<GitHubIssueOrPullRequest>(gitHub, wholePullRequestsQuery, [authored, commented, reviewed].flatMap(nodesOf), { login }),
    nodesById<GitHubIssueOrPullRequest>(gitHub, involvedPullRequestsQuery, nodesOf(involved)),
  ]);
  return [...whole, ...others];
}

async function issuesOf(gitHub: GitHubApi, login: string, from: Date) {
  const { issues } = await gitHub.query<IssuesAnswer>(issuesQuery, issueSearchOf(login, from));
  return nodesById<GitHubIssueOrPullRequest>(gitHub, wholeIssuesQuery, nodesOf(issues));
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
  const answers = await Promise.all([
    ...batchesOf(references).map((batch) => gitHub.query<FromEventsAnswer>(numbersFromEventsQuery(batch), { login })),
    ...batchesOf(heads).map((batch) => gitHub.query<FromEventsAnswer>(headsFromEventsQuery(batch), { member: id, since: since.toISOString() })),
  ]);
  const repositories = answers.flatMap((answer) => Object.values(answer)).filter((repository) => repository !== null);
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

function mergesAnotherBranch({ parents }: GitHubCommitDetails) {
  return parents.totalCount > 1;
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

function latestOf(commits: CommitInRepository[]) {
  return [...commits].sort((a, b) => new Date(b.authoredDate).getTime() - new Date(a.authoredDate).getTime()).slice(0, mostCommits);
}

async function momentsOfCommits(gitHub: GitHubApi, commits: CommitInRepository[], numbered: GitHubIssueOrPullRequest[]): Promise<ActivityMoment[]> {
  const details = await nodesById<GitHubCommitDetails>(gitHub, commitDetailsQuery, commits);
  const detailsByOid = new Map(details.map((found) => [found.oid, found]));
  const pullRequestsOfCommits = details.flatMap(({ associatedPullRequests }) => nodesOf(associatedPullRequests));
  const mergeCommits = new Set([...numbered.filter(isPullRequest), ...pullRequestsOfCommits].flatMap(commitOfMerge));
  return commits.flatMap((commit) => {
    const found = detailsByOid.get(commit.oid);
    if (!found || mergesAnotherBranch(found) || mergeCommits.has(commit.oid)) return [];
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
    const [pullRequests, issues, events] = await Promise.all([
      pullRequestsOf(gitHub, member.login, from),
      issuesOf(gitHub, member.login, from),
      eventsOf(gitHub, member.login, from),
    ]);
    const found = [...pullRequests, ...issues];
    const fromEvents = await readFromEvents(gitHub, member, from, numbersIn(events, found), headsIn(events, commitsOf(found)));
    const numbered = [...found, ...fromEvents.numbered];
    const ownCommits = firstPer([...commitsOf(numbered), ...fromEvents.pushed], ({ oid }) => oid).filter(
      ({ author, authoredDate }) => author?.user?.login === member.login && isInRange(new Date(authoredDate)),
    );
    const moments = [...numbered.flatMap((item) => momentsOfNumbered(item, member.login)), ...(await momentsOfCommits(gitHub, latestOf(ownCommits), numbered))];
    return firstPer(moments, ({ id }) => id).filter(({ at }) => isInRange(at));
  };
}
