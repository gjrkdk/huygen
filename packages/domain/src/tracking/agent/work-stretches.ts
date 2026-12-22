import type { AgentEventKind } from "@huygen/db";
import type { TimeSpan } from "../suggestion";
import type { AgentPlace } from "./agent-events";

export interface SessionEvent {
  kind: AgentEventKind;
  at: Date;
  place: AgentPlace;
  branch: string | null;
}

export interface WorkStretch extends TimeSpan {
  place: AgentPlace;
  branch: string | null;
  prompts: number;
  endedWithoutStop: boolean;
}

const longestSilenceMilliseconds = 15 * 60 * 1000;

const stopsBeforeOthers = ({ kind }: SessionEvent) => (kind === "stop" ? 0 : 1);

function inOrder(events: SessionEvent[]) {
  return [...events].sort((one, other) => one.at.getTime() - other.at.getTime() || stopsBeforeOthers(one) - stopsBeforeOthers(other));
}

function isSilentTooLong({ endsAt }: WorkStretch, { at }: SessionEvent) {
  return at.getTime() - endsAt.getTime() > longestSilenceMilliseconds;
}

function startsAgain({ kind }: SessionEvent) {
  return kind === "prompt" || kind === "session_start";
}

export function workStretchesOf(events: SessionEvent[]): WorkStretch[] {
  const stretches: WorkStretch[] = [];
  let open: WorkStretch | null = null;
  for (const event of inOrder(events)) {
    const { kind, at, place, branch } = event;
    if (open && startsAgain(event) && isSilentTooLong(open, event)) open = null;
    if (!open && kind === "prompt") {
      open = { startsAt: at, endsAt: at, place, branch, prompts: 0, endedWithoutStop: true };
      stretches.push(open);
    }
    if (!open) continue;
    open.endsAt = at;
    if (kind === "prompt") open.prompts += 1;
    if (kind === "stop") {
      open.endedWithoutStop = false;
      open = null;
    }
  }
  return stretches;
}
