import { roundedDownToFiveMinutes, roundedUpToFiveMinutes } from "../duration";
import type { TimeSpan } from "../suggestion";
import type { ActivityMoment } from "./activity-source";

const minute = 60_000;
export const leadIn = 15 * minute;
const longestPause = 45 * minute;
const shortestBlock = 5 * minute;

export interface MomentRules {
  isHandled: (moment: ActivityMoment) => boolean;
  groupKeyOf: (moment: ActivityMoment) => string;
}

interface ActivityBlock extends TimeSpan {
  kind: "block";
  moments: ActivityMoment[];
}

interface MomentQuestion {
  kind: "moment_question";
  moments: ActivityMoment[];
}

export type ActivityGroup = ActivityBlock | MomentQuestion;

interface Stretch {
  from: number;
  to: number;
}

function freeStretches(busy: TimeSpan[]): Stretch[] {
  const stretches: Stretch[] = [];
  let from = -Infinity;
  for (const { startsAt, endsAt } of [...busy].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    if (startsAt.getTime() > from) stretches.push({ from, to: startsAt.getTime() });
    from = Math.max(from, endsAt.getTime());
  }
  return [...stretches, { from, to: Infinity }];
}

export function inOrder(a: ActivityMoment, b: ActivityMoment) {
  return a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id);
}

function belongTogether(one: ActivityMoment, next: ActivityMoment, groupKeyOf: MomentRules["groupKeyOf"]) {
  return groupKeyOf(one) === groupKeyOf(next) && next.at.getTime() - one.at.getTime() <= longestPause;
}

function groupsOf(moments: ActivityMoment[], { isHandled, groupKeyOf }: MomentRules) {
  const groups: ActivityMoment[][] = [];
  let previous: ActivityMoment | null = null;
  for (const moment of moments) {
    if (isHandled(moment)) {
      previous = null;
      continue;
    }
    if (previous && belongTogether(previous, moment, groupKeyOf)) groups.at(-1)!.push(moment);
    else groups.push([moment]);
    previous = moment;
  }
  return groups;
}

export function blocksAndQuestionsOf(moments: ActivityMoment[], busy: TimeSpan[], rules: MomentRules): ActivityGroup[] {
  const ordered = [...moments].sort(inOrder);
  return freeStretches(busy).flatMap(({ from, to }) => {
    const groups: ActivityGroup[] = [];
    let earliestStart = from;
    for (const group of groupsOf(ordered.filter(({ at }) => at.getTime() >= from && at.getTime() < to), rules)) {
      const start = Math.max(roundedDownToFiveMinutes(group[0]!.at.getTime() - leadIn), earliestStart);
      const end = Math.min(roundedUpToFiveMinutes(group.at(-1)!.at.getTime()), to);
      if (group.length < 2 || end - start < shortestBlock) {
        groups.push({ kind: "moment_question", moments: group });
        continue;
      }
      groups.push({ kind: "block", startsAt: new Date(start), endsAt: new Date(end), moments: group });
      earliestStart = end;
    }
    return groups;
  });
}
