import type { ActivityInstallation, ListInstallations } from "@huygen/domain";
import { gitHubApi, gitHubServer } from "./github-api";

const mostPerPage = 100;

interface GitHubInstallation {
  account: { login?: string } | null;
  repository_selection: ActivityInstallation["repositories"];
  suspended_at: string | null;
}

export function gitHubInstallations(server = gitHubServer): ListInstallations {
  return async (accessToken) => {
    const gitHub = gitHubApi(server, accessToken);
    const found: GitHubInstallation[] = [];
    let latest: GitHubInstallation[];
    let number = 0;
    do {
      number += 1;
      latest = (await gitHub.get<{ installations: GitHubInstallation[] }>(`/user/installations?per_page=${mostPerPage}&page=${number}`)).installations;
      found.push(...latest);
    } while (latest.length === mostPerPage);
    return found
      .filter(({ suspended_at }) => suspended_at === null)
      .flatMap(({ account, repository_selection }) => (account?.login ? [{ account: account.login, repositories: repository_selection }] : []));
  };
}
