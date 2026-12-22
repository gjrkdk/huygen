import { ActivityAccessRefused, ActivityUnavailable } from "@huygen/domain";

const officialApi = "https://api.github.com";
const timeoutMilliseconds = 15_000;
const refusals = [403, 404, 422];
const partialAnswerErrors = ["FORBIDDEN", "NOT_FOUND"];

export interface GitHubServer {
  fetch: typeof fetch;
  baseUrl: string;
}

export const gitHubServer: GitHubServer = { fetch: (input, init) => fetch(input, init), baseUrl: officialApi };

export class GitHubRefused extends ActivityUnavailable {}

interface GraphQlAnswer<Data> {
  data?: Data | null;
  errors?: { type?: string }[];
}

function isRateLimited({ headers }: Response) {
  return headers.get("x-ratelimit-remaining") === "0" || headers.has("retry-after");
}

function unavailable(): never {
  throw new ActivityUnavailable();
}

export function gitHubApi({ fetch, baseUrl }: GitHubServer, accessToken: string) {
  async function ask<Answer>(path: string, init: RequestInit = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json", "user-agent": "Huygen" },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(unavailable);
    if (response.status === 401) throw new ActivityAccessRefused();
    if (refusals.includes(response.status) && !isRateLimited(response)) throw new GitHubRefused();
    if (!response.ok) throw new ActivityUnavailable();
    return (await response.json().catch(unavailable)) as Answer;
  }

  return {
    get: <Answer>(path: string) => ask<Answer>(path),

    async query<Data>(query: string, variables: Record<string, unknown> = {}) {
      const { data, errors = [] } = await ask<GraphQlAnswer<Data>>("/graphql", { method: "POST", body: JSON.stringify({ query, variables }) });
      if (!data || errors.some(({ type }) => !type || !partialAnswerErrors.includes(type))) throw new ActivityUnavailable();
      return data;
    },
  };
}

export type GitHubApi = ReturnType<typeof gitHubApi>;
