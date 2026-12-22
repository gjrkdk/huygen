import type { GithubProfile } from "better-auth/social-providers";
import { providerTimeoutMilliseconds } from "./grant-revocation";

interface GitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

const gitHubApi = "https://api.github.com";

const noreplyAddress = /@users\.noreply\.github\.com$/i;

async function fromGitHub<Answer>(path: string, accessToken: string): Promise<Answer | null> {
  try {
    const response = await fetch(`${gitHubApi}${path}`, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json", "user-agent": "Huygen" },
      signal: AbortSignal.timeout(providerTimeoutMilliseconds),
    });
    if (response.ok) return (await response.json()) as Answer;
    console.error(`GitHub answered ${response.status} to ${path} while signing in; a 403 on /user/emails means the GitHub App lacks the account permission Email addresses.`);
    return null;
  } catch (error) {
    console.error(`GitHub could not be read for ${path} while signing in:`, error);
    return null;
  }
}

function verifiedAddressOf(emails: GitHubEmail[]) {
  const reachable = emails.filter(({ email, verified }) => verified && !noreplyAddress.test(email));
  return reachable.find(({ primary }) => primary) ?? reachable[0];
}

export async function gitHubUserInfo({ accessToken }: { accessToken?: string | undefined }) {
  if (!accessToken) return null;
  const [user, emails] = await Promise.all([fromGitHub<GithubProfile>("/user", accessToken), fromGitHub<GitHubEmail[]>("/user/emails", accessToken)]);
  if (!user || !emails) return null;
  const verified = verifiedAddressOf(emails);
  const unverified = emails.find(({ primary }) => primary)?.email ?? user.email;
  return {
    user: { name: user.name || user.login, email: verified?.email ?? unverified, emailVerified: verified !== undefined },
    data: user,
  };
}
