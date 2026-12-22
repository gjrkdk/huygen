import type { ActivityPlaceKind } from "@huygen/db";
import type { TimeRange } from "../suggestion";

export const activityProviders = ["github", "linear"] as const;

export type ActivityProvider = (typeof activityProviders)[number];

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
] as const;

export type MomentKind = (typeof momentKinds)[number];

export interface ActivityPlace {
  kind: ActivityPlaceKind;
  id: string;
  name: string;
}

export interface ActivityMoment {
  id: string;
  source: ActivityProvider;
  kind: MomentKind;
  at: Date;
  places: [ActivityPlace, ...ActivityPlace[]];
  title: string;
  url: string;
  madeWithAgent: boolean;
}

export interface ActivitySource {
  momentsOf(userId: string, range: TimeRange): Promise<ActivityMoment[]>;
}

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
