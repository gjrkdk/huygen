import type { ActivityMoment, MomentKind, ReadActivity } from "@huygen/domain";
import { namesCodingAgent } from "./coding-agents";
import { gitHubApi, GitHubRefused, gitHubServer, type GitHubApi } from "./github-api";
import {
  commitDetailsQuery,
  fromEventsQuery,
  memberQuery,
  mostCommitDetails,
  issueSearchOf,
  issuesQuery,
  pullRequestSearchesOf,
  pullRequestsQuery,
  type CommitDetailsAnswer,
  type FromEventsAnswer,
  type GitHubCommit,
  type GitHubPullRequest,
  type GitHubTopic,
  type IssuesAnswer,
  type MemberAnswer,
  type Nodes,
  type PullRequestsAnswer,
  type PushedHead,
  type TopicReference,
} from "./github-activity-queries";

const eventsPerPage = 100;
const mostEventPages = 3;
const mostTopicsFromEvents = 50;
const mostHeadsFromEvents = 25;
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
  repository: string;
}

function nodesOf<Node>(connection: Nodes<Node>): Node[] {
  return (connection?.nodes ?? []).filter((node) => node !== null);
}

function firstPer<Item>(items: Item[], keyOf: (item: Item) => string): Item[] {
  const first = new Map<string, Item>();
  for (const item of items) if (!first.has(keyOf(item))) first.set(keyOf(item), item);
  return [...first.values()];
}

function topicKeyOf(repository: string, number: number) {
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

function topicsIn(events: GitHubEvent[], found: GitHubTopic[]): TopicReference[] {
  const known = new Set(found.map(({ repository, number }) => topicKeyOf(repository.nameWithOwner, number)));
  const references = events.flatMap(({ repo, payload }) => {
    const number = (payload.pull_request ?? payload.issue)?.number;
    return number === undefined || !payload.action || !actionsOfMoments.includes(payload.action) ? [] : [{ repository: repo.name, number }];
  });
  return firstPer(references, ({ repository, number }) => topicKeyOf(repository, number))
    .filter(({ repository, number }) => !known.has(topicKeyOf(repository, number)))
    .slice(0, mostTopicsFromEvents);
}

function headsIn(events: GitHubEvent[], found: CommitInRepository[]): PushedHead[] {
  const known = new Set(found.map(({ oid }) => oid));
  const pushes = events.flatMap(({ type, repo, payload: { ref, head } }) => (type === "PushEvent" && ref && head ? [{ repository: repo.name, ref, head }] : []));
  return firstPer(pushes, ({ repository, ref }) => `${repository} ${ref}`)
    .filter(({ head }) => !known.has(head))
    .slice(0, mostHeadsFromEvents);
}

async function readFromEvents(gitHub: GitHubApi, { login, id }: Member, since: Date, topics: TopicReference[], heads: PushedHead[]) {
  if (topics.length === 0 && heads.length === 0) return { topics: [], pushed: [] };
  const answer = await gitHub.query<FromEventsAnswer>(fromEventsQuery(topics, heads), {
    ...(topics.length > 0 ? { login } : {}),
    ...(heads.length > 0 ? { member: id, since: since.toISOString() } : {}),
  });
  const repositories = Object.values(answer).filter((repository) => repository !== null);
  return {
    topics: repositories.flatMap(({ issueOrPullRequest }) => issueOrPullRequest ?? []),
    pushed: repositories.flatMap(({ nameWithOwner, object }) => nodesOf(object?.history).map((commit) => ({ ...commit, repository: nameWithOwner! }))),
  };
}

function isPullRequest(topic: GitHubTopic): topic is GitHubPullRequest {
  return topic.__typename === "PullRequest";
}

function commitsOf(topics: GitHubTopic[]): CommitInRepository[] {
  return topics.filter(isPullRequest).flatMap(({ repository, commits }) => nodesOf(commits).map(({ commit }) => ({ ...commit, repository: repository.nameWithOwner })));
}

function momentIn(repository: string, kind: MomentKind, at: string, title: string, url: string): ActivityMoment {
  return {
    id: `${kind} ${url} ${new Date(at).toISOString()}`,
    source: "github",
    kind,
    at: new Date(at),
    places: [{ kind: "repository", id: repository, name: repository }],
    title,
    url,
    madeWithAgent: false,
  };
}

function momentsOfTopic(topic: GitHubTopic, login: string): ActivityMoment[] {
  const isOwn = (account: { login?: string } | null) => account?.login === login;
  const moment = (kind: MomentKind, at: string, url = topic.url) => momentIn(topic.repository.nameWithOwner, kind, at, topic.title, url);
  const ownClosings = nodesOf(topic.timelineItems).filter(({ actor }) => isOwn(actor));
  const comments = nodesOf(topic.comments)
    .filter(({ author }) => isOwn(author))
    .map(({ createdAt, url }) => moment("comment", createdAt, url));
  if (!isPullRequest(topic)) {
    return [
      ...(isOwn(topic.author) ? [moment("issue_opened", topic.createdAt)] : []),
      ...comments,
      ...ownClosings.filter(({ closer }) => !closer).map(({ createdAt }) => moment("issue_closed", createdAt)),
    ];
  }
  const { mergedAt } = topic;
  const isPartOfMerge = (closedAt: string) => mergedAt !== null && new Date(closedAt) >= new Date(mergedAt);
  return [
    ...(isOwn(topic.author) ? [moment("pull_request_opened", topic.createdAt)] : []),
    ...comments,
    ...nodesOf(topic.reviews).flatMap(({ author, submittedAt, url }) => (isOwn(author) && submittedAt ? [moment("review", submittedAt, url)] : [])),
    ...ownClosings.flatMap(({ __typename, createdAt }) => {
      if (__typename === "MergedEvent") return [moment("pull_request_merged", createdAt)];
      return isPartOfMerge(createdAt) ? [] : [moment("pull_request_closed", createdAt)];
    }),
  ];
}

async function detailsOf(gitHub: GitHubApi, commits: CommitInRepository[]) {
  const batches = Array.from({ length: Math.ceil(commits.length / mostCommitDetails) }, (_, index) =>
    commits.slice(index * mostCommitDetails, (index + 1) * mostCommitDetails).map(({ id }) => id),
  );
  const answers = await Promise.all(batches.map((ids) => gitHub.query<CommitDetailsAnswer>(commitDetailsQuery, { ids })));
  return new Map(answers.flatMap(nodesOf).map((details) => [details.oid, details]));
}

async function momentsOfCommits(gitHub: GitHubApi, commits: CommitInRepository[], topics: GitHubTopic[]): Promise<ActivityMoment[]> {
  const details = await detailsOf(gitHub, commits);
  const mergeCommits = new Set(
    [...topics.filter(isPullRequest), ...[...details.values()].flatMap(({ associatedPullRequests }) => nodesOf(associatedPullRequests))].map(({ mergeCommit }) => mergeCommit?.oid),
  );
  return commits.flatMap(({ oid, authoredDate, repository }) => {
    const commit = details.get(oid);
    if (!commit || mergeCommits.has(oid)) return [];
    const logins = nodesOf(commit.authors).flatMap(({ user }) => user?.login ?? []);
    return {
      ...momentIn(repository, "commit", authoredDate, commit.messageHeadline, commit.url),
      id: `commit ${repository} ${new Date(authoredDate).toISOString()}`,
      madeWithAgent: namesCodingAgent(commit.message, logins),
    };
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
    const found = [authored, commented, reviewed, involved, issues].flatMap((search) => nodesOf<GitHubTopic>(search));
    const fromEvents = await readFromEvents(gitHub, member, from, topicsIn(events, found), headsIn(events, commitsOf(found)));
    const topics = [...found, ...fromEvents.topics];
    const ownCommits = firstPer([...commitsOf(topics), ...fromEvents.pushed], ({ oid }) => oid).filter(
      ({ author, authoredDate }) => author?.user?.login === member.login && isInRange(new Date(authoredDate)),
    );
    const moments = [...topics.flatMap((topic) => momentsOfTopic(topic, member.login)), ...(await momentsOfCommits(gitHub, ownCommits, topics))];
    return firstPer(moments, ({ id }) => id).filter(({ at }) => isInRange(at));
  };
}
