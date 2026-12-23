import type { ActivityPlaceKind } from "@huygen/db";
import type { TimeRange } from "../suggestion";

export const activityProviders = ["github", "linear"] as const;

export type ActivityProvider = (typeof activityProviders)[number];

export const momentSources = [...activityProviders, "agent"] as const;

export type MomentSource = (typeof momentSources)[number];

export const momentKinds = [
  "commit",
  "pull_request_opened",
  "pull_request_merged",
  "pull_request_closed",
  "review",
  "comment",
  "issue_opened",
  "issue_closed",
  "status_change",
  "prompt",
] as const;

export type MomentKind = (typeof momentKinds)[number];

export interface ActivityPlace {
  kind: ActivityPlaceKind;
  id: string;
  name: string;
}

export interface ActivityMoment {
  id: string;
  source: MomentSource;
  agent?: string;
  kind: MomentKind;
  at: Date;
  places: [ActivityPlace, ...ActivityPlace[]];
  title: string | null;
  url: string | null;
  madeWithAgent: boolean;
}

export interface ProviderActivity {
  provider: ActivityProvider;
  momentsOf(userId: string, range: TimeRange, rangeToKeep?: TimeRange): Promise<ActivityMoment[]>;
}

export interface FoundActivity {
  moments: ActivityMoment[];
  unavailableSources: ActivityProvider[];
}

export interface ActivitySource {
  momentsOf(userId: string, range: TimeRange, rangeToKeep?: TimeRange): Promise<FoundActivity>;
}

export type ReadActivity = (accessToken: string, range: TimeRange) => Promise<ActivityMoment[]>;

export class NoActivitySourceConnected extends Error {
  constructor() {
    super("Nothing is connected that Huygen can suggest hours from your activity with.");
  }
}

export class ActivityAccessRefused extends Error {
  constructor() {
    super("The provider no longer accepts Huygen's access to your activity.");
  }
}

export class ActivityUnavailable extends Error {
  constructor() {
    super("Your activity could not be reached. Try again in a moment.");
  }
}

export function combinedActivity(providers: ProviderActivity[]): ActivitySource {
  return {
    async momentsOf(userId, range, rangeToKeep) {
      const answers = await Promise.all(
        providers.map(async ({ provider, momentsOf }): Promise<FoundActivity | null> => {
          try {
            return { moments: await momentsOf(userId, range, rangeToKeep), unavailableSources: [] };
          } catch (error) {
            if (error instanceof NoActivitySourceConnected) return null;
            if (error instanceof ActivityUnavailable) return { moments: [], unavailableSources: [provider] };
            throw error;
          }
        }),
      );
      const connected = answers.filter((answer) => answer !== null);
      if (connected.length === 0) throw new NoActivitySourceConnected();
      return {
        moments: connected.flatMap(({ moments }) => moments),
        unavailableSources: connected.flatMap(({ unavailableSources }) => unavailableSources),
      };
    },
  };
}
