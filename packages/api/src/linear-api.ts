import { ActivityAccessRefused, ActivityUnavailable } from "@huygen/domain";

const timeoutMilliseconds = 15_000;
const authenticationError = "AUTHENTICATION_ERROR";

export interface LinearServer {
  fetch: typeof fetch;
  url: string;
}

export const linearServer: LinearServer = { fetch: (input, init) => fetch(input, init), url: "https://api.linear.app/graphql" };

interface GraphQlAnswer<Data> {
  data?: Data | null;
  errors?: { extensions?: { code?: string } }[];
}

function unavailable(): never {
  throw new ActivityUnavailable();
}

export function linearApi({ fetch, url }: LinearServer, accessToken: string) {
  return {
    async query<Data>(query: string, variables: Record<string, unknown>) {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", "user-agent": "Huygen" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeoutMilliseconds),
      }).catch(unavailable);
      if (response.status === 401) throw new ActivityAccessRefused();
      const { data, errors = [] } = (await response.json().catch(unavailable)) as GraphQlAnswer<Data>;
      if (errors.some(({ extensions }) => extensions?.code === authenticationError)) throw new ActivityAccessRefused();
      if (!response.ok || !data || errors.length > 0) throw new ActivityUnavailable();
      return data;
    },
  };
}

export type LinearApi = ReturnType<typeof linearApi>;
