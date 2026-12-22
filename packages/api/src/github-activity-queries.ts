export const mostCommitDetails = 100;

interface Connection<Node> {
  nodes: (Node | null)[] | null;
}

export type Nodes<Node> = Connection<Node> | null | undefined;

interface Account {
  login?: string;
}

interface Written {
  author: Account | null;
  createdAt: string;
  url: string;
}

interface Closing {
  __typename: "MergedEvent" | "ClosedEvent";
  actor: Account | null;
  createdAt: string;
  closer?: { __typename: string } | null;
}

interface Repository {
  nameWithOwner: string;
}

interface Topic extends Written {
  number: number;
  title: string;
  repository: Repository;
  timelineItems: Nodes<Closing>;
  comments?: Nodes<Written>;
}

export interface GitHubCommit {
  id: string;
  oid: string;
  authoredDate: string;
  author: { user: Account | null } | null;
}

export interface GitHubPullRequest extends Topic {
  __typename: "PullRequest";
  mergedAt: string | null;
  mergeCommit: { oid: string } | null;
  commits?: Nodes<{ commit: GitHubCommit }>;
  reviews?: Nodes<{ author: Account | null; submittedAt: string | null; url: string }>;
}

export interface GitHubIssue extends Topic {
  __typename: "Issue";
}

export type GitHubTopic = GitHubPullRequest | GitHubIssue;

export interface GitHubCommitDetails {
  oid: string;
  messageHeadline: string;
  message: string;
  url: string;
  authors: Nodes<{ user: Account | null }>;
  associatedPullRequests: Nodes<{ mergeCommit: { oid: string } | null }>;
}

const commitFields = "id oid authoredDate author { user { login } }";

const topicFields = "__typename number title url createdAt repository { nameWithOwner } author { login }";

const writtenComments = "comments(last: 100) { nodes { author { login } createdAt url } }";

const closedPullRequest = `
fragment ClosedPullRequest on PullRequest {
  ${topicFields}
  mergedAt
  mergeCommit { oid }
  timelineItems(last: 20, itemTypes: [MERGED_EVENT, CLOSED_EVENT]) {
    nodes {
      __typename
      ... on MergedEvent { actor { login } createdAt }
      ... on ClosedEvent { actor { login } createdAt }
    }
  }
}`;

const wholePullRequest = `
fragment WholePullRequest on PullRequest {
  ...ClosedPullRequest
  commits(last: 100) { nodes { commit { ${commitFields} } } }
  reviews(last: 100, author: $login) { nodes { author { login } submittedAt url } }
  ${writtenComments}
}`;

const wholeIssue = `
fragment WholeIssue on Issue {
  ${topicFields}
  ${writtenComments}
  timelineItems(last: 20, itemTypes: [CLOSED_EVENT]) {
    nodes { __typename ... on ClosedEvent { actor { login } createdAt closer { __typename } } }
  }
}`;

export const memberQuery = "query Member { viewer { login id } }";

export interface MemberAnswer {
  viewer: { login: string; id: string };
}

export const pullRequestsQuery = `
query PullRequests($login: String!, $authored: String!, $commented: String!, $reviewed: String!, $involved: String!) {
  authored: search(type: ISSUE, query: $authored, first: 50) { nodes { ...WholePullRequest } }
  commented: search(type: ISSUE, query: $commented, first: 50) { nodes { ...WholePullRequest } }
  reviewed: search(type: ISSUE, query: $reviewed, first: 50) { nodes { ...WholePullRequest } }
  involved: search(type: ISSUE, query: $involved, first: 100) { nodes { ...ClosedPullRequest } }
}
${closedPullRequest}
${wholePullRequest}`;

export type PullRequestsAnswer = Record<"authored" | "commented" | "reviewed" | "involved", Nodes<GitHubPullRequest>>;

export const issuesQuery = `
query Issues($issues: String!) {
  issues: search(type: ISSUE, query: $issues, first: 100) { nodes { ...WholeIssue } }
}
${wholeIssue}`;

export interface IssuesAnswer {
  issues: Nodes<GitHubIssue>;
}

function changedSince(from: Date) {
  return `updated:>=${from.toISOString().slice(0, 19)}Z sort:updated-desc`;
}

export function pullRequestSearchesOf(login: string, from: Date) {
  const changed = changedSince(from);
  return {
    login,
    authored: `is:pr author:${login} ${changed}`,
    commented: `is:pr commenter:${login} -author:${login} ${changed}`,
    reviewed: `is:pr reviewed-by:${login} -author:${login} -commenter:${login} ${changed}`,
    involved: `is:pr involves:${login} -author:${login} -commenter:${login} ${changed}`,
  };
}

export function issueSearchOf(login: string, from: Date) {
  return { issues: `is:issue involves:${login} ${changedSince(from)}` };
}

export interface TopicReference {
  repository: string;
  number: number;
}

export interface PushedHead {
  repository: string;
  head: string;
}

function inRepository(fullName: string) {
  const [owner = "", name = ""] = fullName.split("/");
  return `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)})`;
}

export function fromEventsQuery(topics: TopicReference[], heads: PushedHead[]) {
  return `
query FromEvents(${topics.length > 0 ? "$login: String!, " : ""}${heads.length > 0 ? "$member: ID!, $since: GitTimestamp!" : ""}) {
  ${topics
    .map(({ repository, number }, index) => `topic${index}: ${inRepository(repository)} { issueOrPullRequest(number: ${number}) { ...WholePullRequest ...WholeIssue } }`)
    .join("\n  ")}
  ${heads
    .map(
      ({ repository, head }, index) =>
        `head${index}: ${inRepository(repository)} { nameWithOwner object(oid: ${JSON.stringify(head)}) { ... on Commit { history(first: 100, since: $since, author: { id: $member }) { nodes { ${commitFields} } } } } }`,
    )
    .join("\n  ")}
}
${topics.length > 0 ? [closedPullRequest, wholePullRequest, wholeIssue].join("\n") : ""}`;
}

interface FromEvents extends Partial<Repository> {
  issueOrPullRequest?: GitHubTopic | null;
  object?: { history?: Nodes<GitHubCommit> } | null;
}

export type FromEventsAnswer = Record<string, FromEvents | null>;

export const commitDetailsQuery = `
query CommitDetails($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Commit {
      oid
      messageHeadline
      message
      url
      authors(first: 10) { nodes { user { login } } }
      associatedPullRequests(first: 5) { nodes { mergeCommit { oid } } }
    }
  }
}`;

export type CommitDetailsAnswer = Connection<GitHubCommitDetails>;
