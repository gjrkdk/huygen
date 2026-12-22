import type { ActivityMoment, MomentKind, ReadActivity } from "@huygen/domain";
import { firstPer } from "./first-per";
import {
  changedIssuesQuery,
  ownWorkQuery,
  type ChangedIssue,
  type ChangedIssuesAnswer,
  type CreatedIssue,
  type LinearComment,
  type LinearIssue,
  type OwnWorkAnswer,
} from "./linear-activity-queries";
import { linearApi, linearServer, type LinearApi } from "./linear-api";

const mostPagesOfChangedIssues = 4;

interface Recorded {
  id: string;
  createdAt: string;
}

function placesOf({ project, team }: LinearIssue): ActivityMoment["places"] {
  const ofTeam = { kind: "linear_team" as const, id: team.id, name: team.name };
  return project ? [{ kind: "linear_project", id: project.id, name: project.name }, ofTeam] : [ofTeam];
}

function momentOf(kind: MomentKind, { id, createdAt }: Recorded, issue: LinearIssue, url = issue.url): ActivityMoment {
  return { id: `${kind} ${id}`, source: "linear", kind, at: new Date(createdAt), places: placesOf(issue), title: issue.title, url, madeWithAgent: false };
}

function isBy(memberId: string, actorId: string | null | undefined, botActor: object | null) {
  return actorId === memberId && botActor === null;
}

function commentMoments(comments: LinearComment[], memberId: string) {
  return comments.flatMap((comment) => {
    const issue = comment.issue ?? comment.documentContent?.issue;
    return issue && isBy(memberId, comment.user?.id, comment.botActor) ? [momentOf("comment", comment, issue, comment.url)] : [];
  });
}

function creationMoments(created: CreatedIssue[], memberId: string) {
  return created.filter(({ creator, botActor }) => isBy(memberId, creator?.id, botActor)).map((issue) => momentOf("issue_opened", issue, issue));
}

function statusChangeMoments(changed: ChangedIssue[], memberId: string) {
  return changed.flatMap((issue) =>
    issue.history.nodes
      .filter(({ actorId, botActor, fromStateId, toStateId }) => fromStateId !== null && toStateId !== null && isBy(memberId, actorId, botActor))
      .map((entry) => momentOf("status_change", entry, issue)),
  );
}

async function ownWorkOf(linear: LinearApi, from: string, to: string) {
  const { viewer, comments, created } = await linear.query<OwnWorkAnswer>(ownWorkQuery, { from, to });
  return [...commentMoments(comments.nodes, viewer.id), ...creationMoments(created.nodes, viewer.id)];
}

async function statusChangesOf(linear: LinearApi, from: string) {
  const moments: ActivityMoment[] = [];
  let after: string | null = null;
  for (let page = 1; page <= mostPagesOfChangedIssues; page += 1) {
    const { viewer, changed }: ChangedIssuesAnswer = await linear.query<ChangedIssuesAnswer>(changedIssuesQuery, { from, after });
    moments.push(...statusChangeMoments(changed.nodes, viewer.id));
    if (!changed.pageInfo.hasNextPage) break;
    after = changed.pageInfo.endCursor;
  }
  return moments;
}

export function linearActivityReader(server = linearServer): ReadActivity {
  return async (accessToken, { from, to }) => {
    const linear = linearApi(server, accessToken);
    const found = await Promise.all([ownWorkOf(linear, from.toISOString(), to.toISOString()), statusChangesOf(linear, from.toISOString())]);
    return firstPer(found.flat(), ({ id }) => id).filter(({ at }) => at >= from && at < to);
  };
}
