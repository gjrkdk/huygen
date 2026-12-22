export interface Connection<Node> {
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

export interface GitHubRepository {
  nameWithOwner: string;
  parent?: { nameWithOwner: string } | null;
}

export interface MergedAs {
  headRefOid: string;
  mergeCommit: { oid: string } | null;
}

interface Numbered extends Written {
  number: number;
  title: string;
  repository: GitHubRepository;
  timelineItems: Nodes<Closing>;
  comments?: Nodes<Written>;
}

export interface GitHubCommit {
  id: string;
  oid: string;
  authoredDate: string;
  author: { user: Account | null } | null;
}

export interface GitHubPullRequest extends Numbered, MergedAs {
  __typename: "PullRequest";
  mergedAt: string | null;
  commits?: Nodes<{ commit: GitHubCommit }>;
  reviews?: Nodes<{ author: Account | null; submittedAt: string | null; url: string }>;
}

export interface GitHubIssue extends Numbered {
  __typename: "Issue";
}

export type GitHubIssueOrPullRequest = GitHubPullRequest | GitHubIssue;

export interface GitHubCommitDetails {
  oid: string;
  messageHeadline: string;
  message: string;
  url: string;
  authors: Nodes<{ user: Account | null }>;
  associatedPullRequests: Nodes<MergedAs>;
  parents: { totalCount: number };
}

const commitFields = "id oid authoredDate author { user { login } }";

const repositoryFields = "nameWithOwner parent { nameWithOwner }";

const mergedAsFields = "headRefOid mergeCommit { oid }";

const sharedFields = `__typename number title url createdAt repository { ${repositoryFields} } author { login }`;

const writtenComments = "comments(last: 100) { nodes { author { login } createdAt url } }";

const involvedPullRequest = `
fragment InvolvedPullRequest on PullRequest {
  ${sharedFields}
  mergedAt
  ${mergedAsFields}
  commits(last: 100) { nodes { commit { ${commitFields} } } }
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
  ...InvolvedPullRequest
  reviews(last: 100, author: $login) { nodes { author { login } submittedAt url } }
  ${writtenComments}
}`;

const wholeIssue = `
fragment WholeIssue on Issue {
  ${sharedFields}
  ${writtenComments}
  timelineItems(last: 20, itemTypes: [CLOSED_EVENT]) {
    nodes { __typename ... on ClosedEvent { actor { login } createdAt closer { __typename } } }
  }
}`;

export const memberQuery = "query Member { viewer { login id } }";

export interface MemberAnswer {
  viewer: { login: string; id: string };
}

export interface Found {
  id: string;
}

export const pullRequestsQuery = `
query PullRequests($authored: String!, $commented: String!, $reviewed: String!, $involved: String!) {
  authored: search(type: ISSUE, query: $authored, first: 50) { nodes { ... on PullRequest { id } } }
  commented: search(type: ISSUE, query: $commented, first: 50) { nodes { ... on PullRequest { id } } }
  reviewed: search(type: ISSUE, query: $reviewed, first: 50) { nodes { ... on PullRequest { id } } }
  involved: search(type: ISSUE, query: $involved, first: 100) { nodes { ... on PullRequest { id } } }
}`;

export type PullRequestsAnswer = Record<"authored" | "commented" | "reviewed" | "involved", Nodes<Found>>;

export const issuesQuery = `
query Issues($issues: String!) {
  issues: search(type: ISSUE, query: $issues, first: 100) { nodes { ... on Issue { id } } }
}`;

export interface IssuesAnswer {
  issues: Nodes<Found>;
}

export const wholePullRequestsQuery = `
query WholePullRequests($ids: [ID!]!, $login: String!) {
  nodes(ids: $ids) { ...WholePullRequest }
}
${involvedPullRequest}
${wholePullRequest}`;

export const involvedPullRequestsQuery = `
query InvolvedPullRequests($ids: [ID!]!) {
  nodes(ids: $ids) { ...InvolvedPullRequest }
}
${involvedPullRequest}`;

export const wholeIssuesQuery = `
query WholeIssues($ids: [ID!]!) {
  nodes(ids: $ids) { ...WholeIssue }
}
${wholeIssue}`;

function changedSince(from: Date) {
  return `updated:>=${from.toISOString().slice(0, 19)}Z sort:updated-desc`;
}

export function pullRequestSearchesOf(login: string, from: Date) {
  const changed = changedSince(from);
  return {
    authored: `is:pr author:${login} ${changed}`,
    commented: `is:pr commenter:${login} -author:${login} ${changed}`,
    reviewed: `is:pr reviewed-by:${login} -author:${login} -commenter:${login} ${changed}`,
    involved: `is:pr involves:${login} -author:${login} -commenter:${login} ${changed}`,
  };
}

export function issueSearchOf(login: string, from: Date) {
  return { issues: `is:issue involves:${login} ${changedSince(from)}` };
}

export interface NumberReference {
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

export function numbersFromEventsQuery(references: NumberReference[]) {
  return `
query NumbersFromEvents($login: String!) {
  ${references
    .map(({ repository, number }, index) => `numbered${index}: ${inRepository(repository)} { issueOrPullRequest(number: ${number}) { ...WholePullRequest ...WholeIssue } }`)
    .join("\n  ")}
}
${involvedPullRequest}
${wholePullRequest}
${wholeIssue}`;
}

export function headsFromEventsQuery(heads: PushedHead[]) {
  return `
query HeadsFromEvents($member: ID!, $since: GitTimestamp!) {
  ${heads
    .map(
      ({ repository, head }, index) =>
        `head${index}: ${inRepository(repository)} { ${repositoryFields} object(oid: ${JSON.stringify(head)}) { ... on Commit { history(first: 100, since: $since, author: { id: $member }) { nodes { ${commitFields} } } } } }`,
    )
    .join("\n  ")}
}`;
}

interface FoundByNumber {
  issueOrPullRequest: GitHubIssueOrPullRequest | null;
}

interface FoundByHead extends GitHubRepository {
  object: { history?: Nodes<GitHubCommit> } | null;
}

export type FromEventsAnswer = Record<string, FoundByNumber | FoundByHead | null>;

export const commitDetailsQuery = `
query CommitDetails($ids: [ID!]!) {
  nodes(ids: $ids) { ...CommitDetails }
}
fragment CommitDetails on Commit {
  oid
  messageHeadline
  message
  url
  authors(first: 10) { nodes { user { login } } }
  associatedPullRequests(first: 5) { nodes { ${mergedAsFields} } }
  parents { totalCount }
}`;
