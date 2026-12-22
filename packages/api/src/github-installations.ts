import { ActivityAccessRefused, ActivityUnavailable, type ActivityInstallation, type ListInstallations } from "@huygen/domain";

const officialApi = "https://api.github.com";
const timeoutMilliseconds = 10_000;
const mostPerPage = 100;

interface GitHubInstallation {
  account: { login?: string } | null;
  repository_selection: ActivityInstallation["repositories"];
  suspended_at: string | null;
}

export function gitHubInstallations(fetchImplementation: typeof fetch = fetch, baseUrl = officialApi): ListInstallations {
  async function page(accessToken: string, number: number) {
    const response = await fetchImplementation(`${baseUrl}/user/installations?per_page=${mostPerPage}&page=${number}`, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json", "user-agent": "Huygen" },
      signal: AbortSignal.timeout(timeoutMilliseconds),
    }).catch(() => {
      throw new ActivityUnavailable();
    });
    if (response.status === 401) throw new ActivityAccessRefused();
    if (!response.ok) throw new ActivityUnavailable();
    const answer = (await response.json().catch(() => {
      throw new ActivityUnavailable();
    })) as { installations: GitHubInstallation[] };
    return answer.installations;
  }

  return async (accessToken) => {
    const found: GitHubInstallation[] = [];
    let latest: GitHubInstallation[];
    let number = 0;
    do {
      number += 1;
      latest = await page(accessToken, number);
      found.push(...latest);
    } while (latest.length === mostPerPage);
    return found
      .filter(({ suspended_at }) => suspended_at === null)
      .flatMap(({ account, repository_selection }) => (account?.login ? [{ account: account.login, repositories: repository_selection }] : []));
  };
}
