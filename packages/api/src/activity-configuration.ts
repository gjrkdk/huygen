import { repository, type ActivityConnection, type ActivityMoment, type ActivitySource } from "@huygen/domain";
import { lastMidnightOf } from "./fake-day";

type Environment = Readonly<Record<string, string | undefined>>;

const minute = 60 * 1000;

const day = 24 * 60 * minute;

const portal: Pick<ActivityMoment, "source" | "places"> = { source: "github", places: [repository("acme/portal")] };

const shop: Pick<ActivityMoment, "source" | "places"> = {
  source: "linear",
  places: [
    { kind: "linear_project", id: "northwind-shop", name: "Northwind shop" },
    { kind: "linear_team", id: "northwind", name: "Northwind" },
  ],
};

type FakeMoment = Pick<ActivityMoment, "source" | "places" | "kind" | "title"> & { daysBefore: number; time: string; madeWithAgent?: boolean };

const fakeMoments: FakeMoment[] = [
  { ...portal, daysBefore: 1, time: "13:20", kind: "issue_opened", title: "Login fails on Safari" },
  { ...portal, daysBefore: 1, time: "13:41", kind: "comment", title: "Login fails on Safari" },
  { ...portal, daysBefore: 0, time: "09:32", kind: "commit", title: "Keep the session on Safari" },
  { ...portal, daysBefore: 0, time: "09:58", kind: "commit", title: "Test the session on Safari" },
  { ...portal, daysBefore: 0, time: "10:05", kind: "commit", title: "Cover the session with tests", madeWithAgent: true },
  { ...portal, daysBefore: 0, time: "10:21", kind: "pull_request_opened", title: "Repair the login on Safari" },
  { ...portal, daysBefore: 0, time: "10:44", kind: "review", title: "Rename the settings" },
  { ...portal, daysBefore: 0, time: "11:20", kind: "commit", title: "Pushed during the weekly" },
  { ...shop, daysBefore: 0, time: "12:20", kind: "status_change", title: "Discount codes" },
  { ...shop, daysBefore: 0, time: "12:55", kind: "comment", title: "Discount codes" },
  { ...portal, daysBefore: 0, time: "16:05", kind: "commit", title: "Tidy the login page" },
  { ...portal, daysBefore: 0, time: "16:18", kind: "pull_request_merged", title: "Repair the login on Safari" },
  { ...portal, daysBefore: 0, time: "19:30", kind: "commit", title: "Update the packages", madeWithAgent: true },
  { ...portal, daysBefore: 0, time: "21:40", kind: "comment", title: "Login fails on Firefox" },
];

function minutesAfterMidnight(time: string) {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  return hours * 60 + minutes;
}

const fakeActivity: ActivitySource = {
  async momentsOf(_userId, range) {
    const lastMidnight = lastMidnightOf(range);
    const moments = fakeMoments.map(({ daysBefore, time, madeWithAgent = false, ...moment }) => {
      const at = new Date(lastMidnight - daysBefore * day + minutesAfterMidnight(time) * minute);
      return { ...moment, id: `${moment.kind} ${at.toISOString()}`, at, url: "https://example.com/activity", madeWithAgent };
    });
    return { moments, unavailableSources: [] };
  },
};

export const fakeActivityConnections: ActivityConnection[] = [
  {
    provider: "github",
    status: "connected",
    installations: [
      { account: "ada-lovelace", repositories: "all" },
      { account: "acme", repositories: "selected" },
    ],
    installUrl: "https://github.com/apps/huygen/installations/new",
  },
  { provider: "linear", status: "connected" },
];

export function activityConnectionsFrom(environment: Environment) {
  return activityFrom(environment) && fakeActivityConnections;
}

export function activityFrom(environment: Environment): ActivitySource | null {
  const activity = environment.ACTIVITY_SOURCE?.trim();
  if (!activity) return null;
  if (activity !== "fake") {
    throw new Error(`ACTIVITY_SOURCE is "${activity}"; leave it out, or set it to "fake" for development and tests.`);
  }
  return fakeActivity;
}
