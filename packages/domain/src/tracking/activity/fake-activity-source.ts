import { randomUUID } from "node:crypto";
import { NoActivitySourceConnected, type ActivityMoment, type ActivityPlace, type ActivitySource } from "./activity-source";

export interface FakeActivitySource extends ActivitySource {
  connect(userId: string, moments: ActivityMoment[]): void;
}

export function repository(name: string): ActivityPlace {
  return { kind: "repository", id: name, name };
}

export function activityMoment(moment: Partial<Omit<ActivityMoment, "at">> & { at: string }): ActivityMoment {
  return {
    id: randomUUID(),
    source: "github",
    kind: "commit",
    places: [repository("acme/portal")],
    title: "Fix the login",
    url: "https://github.com/acme/portal/commit/1f0c2d4",
    madeWithAgent: false,
    ...moment,
    at: new Date(moment.at),
  };
}

export function fakeActivitySource(): FakeActivitySource {
  const activity = new Map<string, ActivityMoment[]>();
  return {
    connect(userId, moments) {
      activity.set(userId, moments);
    },
    async momentsOf(userId, { from, to }) {
      const moments = activity.get(userId);
      if (!moments) throw new NoActivitySourceConnected();
      return { moments: moments.filter(({ at }) => at >= from && at < to), unavailableSources: [] };
    },
  };
}
