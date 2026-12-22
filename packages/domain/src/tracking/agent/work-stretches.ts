import type { AgentEventKind } from "@huygen/db";
import type { TimeSpan } from "../suggestion";
import type { AgentPlace } from "./agent-events";
import { groupedBy } from "./grouped-by";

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

function momentsOf(events: SessionEvent[]) {
  const inOrder = [...events].sort((one, other) => one.at.getTime() - other.at.getTime());
  return groupedBy(inOrder, ({ at }) => at.getTime()).values();
}

function orderedWithin(moment: SessionEvent[], hasOpenStretch: boolean) {
  const stops = moment.filter(({ kind }) => kind === "stop");
  const others = moment.filter(({ kind }) => kind !== "stop");
  const closing = hasOpenStretch ? stops.splice(0, 1) : [];
  return [...closing, ...others, ...stops];
}

function isSilentTooLong({ endsAt }: WorkStretch, { at }: SessionEvent) {
  return at.getTime() - endsAt.getTime() > longestSilenceMilliseconds;
}

function startsOrEndsSession({ kind }: SessionEvent) {
  return kind === "session_start" || kind === "session_end";
}

export function workStretchesOf(events: SessionEvent[]): WorkStretch[] {
  const stretches: WorkStretch[] = [];
  let open: WorkStretch | null = null;
  for (const moment of momentsOf(events)) {
    const ordered: SessionEvent[] = orderedWithin(moment, open !== null);
    for (const event of ordered) {
      const { kind, at, place, branch } = event;
      if (open && isSilentTooLong(open, event)) {
        if (startsOrEndsSession(event)) continue;
        if (kind === "prompt") open = null;
      }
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
  }
  return stretches;
}
