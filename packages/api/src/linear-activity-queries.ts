interface Identified {
  id: string;
}

interface Named extends Identified {
  name: string;
}

export interface LinearIssue extends Identified {
  title: string;
  url: string;
  project: Named | null;
  team: Named;
}

export interface LinearComment extends Identified {
  url: string;
  createdAt: string;
  user: Identified | null;
  botActor: object | null;
  issue: LinearIssue | null;
  documentContent: { issue: LinearIssue | null } | null;
}

export interface CreatedIssue extends LinearIssue {
  createdAt: string;
  creator: Identified | null;
  botActor: object | null;
}

export interface ChangedIssue extends LinearIssue {
  history: {
    nodes: {
      id: string;
      createdAt: string;
      actorId: string | null;
      fromStateId: string | null;
      toStateId: string | null;
      botActor: object | null;
    }[];
  };
}

export interface OwnWorkAnswer {
  viewer: Identified;
  comments: { nodes: LinearComment[] };
  created: { nodes: CreatedIssue[] };
}

export interface ChangedIssuesAnswer {
  viewer: Identified;
  changed: { nodes: ChangedIssue[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
}

const issueFields = "fragment IssueFields on Issue { id title url project { id name } team { id name } }";

export const ownWorkQuery = `query OwnWork($from: DateTimeOrDuration!, $to: DateTimeOrDuration!) {
  viewer { id }
  comments(first: 250, includeArchived: true, filter: { user: { isMe: { eq: true } }, createdAt: { gte: $from, lt: $to } }) {
    nodes {
      id
      url
      createdAt
      user { id }
      botActor { id }
      issue { ...IssueFields }
      documentContent { issue { ...IssueFields } }
    }
  }
  created: issues(first: 250, includeArchived: true, filter: { creator: { isMe: { eq: true } }, createdAt: { gte: $from, lt: $to } }) {
    nodes { ...IssueFields createdAt creator { id } botActor { id } }
  }
}
${issueFields}`;

export const changedIssuesQuery = `query ChangedIssues($from: DateTimeOrDuration!, $after: String) {
  viewer { id }
  changed: issues(
    first: 50
    after: $after
    includeArchived: true
    orderBy: updatedAt
    filter: {
      updatedAt: { gte: $from }
      or: [
        { assignee: { isMe: { eq: true } } }
        { creator: { isMe: { eq: true } } }
        { subscribers: { some: { isMe: { eq: true } } } }
        { activity: { some: { user: { isMe: { eq: true } }, createdAt: { gte: $from } } } }
      ]
    }
  ) {
    nodes {
      ...IssueFields
      history(first: 50) { nodes { id createdAt actorId fromStateId toStateId botActor { id } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}
${issueFields}`;
