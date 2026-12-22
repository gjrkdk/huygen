import { ActivityAccessRefused, ActivityUnavailable } from "@huygen/domain";
import { describe, expect, it } from "vitest";
import { gitHubInstallations } from "../src/github-installations";

const base = "https://github.example";

function gitHubAnswering(answer: (page: number) => Response | Promise<Response>) {
  const asked: { url: URL; authorization: string | null }[] = [];
  const fetchImplementation = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    asked.push({ url, authorization: new Headers(init.headers).get("authorization") });
    return answer(Number(url.searchParams.get("page")));
  }) as typeof fetch;
  return { list: gitHubInstallations({ fetch: fetchImplementation, baseUrl: base }), asked };
}

function publishedInstallation(id: number, login: string, type: "User" | "Organization", changes: object = {}) {
  return {
    id,
    account: {
      login,
      id,
      node_id: "MDQ6VXNlcjE=",
      avatar_url: "https://github.com/images/error/octocat_happy.gif",
      gravatar_id: "",
      url: `https://api.github.com/users/${login}`,
      html_url: `https://github.com/${login}`,
      type,
      site_admin: false,
    },
    access_tokens_url: `https://api.github.com/app/installations/${id}/access_tokens`,
    repositories_url: "https://api.github.com/installation/repositories",
    html_url: `https://github.com/organizations/${login}/settings/installations/${id}`,
    app_id: 1,
    target_id: id,
    target_type: type,
    permissions: { metadata: "read", contents: "read", issues: "read", pull_requests: "read" },
    events: [],
    single_file_name: null,
    has_multiple_single_files: false,
    single_file_paths: [],
    repository_selection: "all",
    created_at: "2017-07-08T16:18:44-04:00",
    updated_at: "2017-07-08T16:18:44-04:00",
    app_slug: "huygen",
    suspended_at: null,
    suspended_by: null,
    ...changes,
  };
}

describe("the installations of the GitHub App", () => {
  it("are the accounts and organizations GitHub lists for the token, without a suspended installation", async () => {
    const { list, asked } = gitHubAnswering(() =>
      Response.json({
        total_count: 3,
        installations: [
          publishedInstallation(1, "octocat", "User"),
          publishedInstallation(2, "acme", "Organization", { repository_selection: "selected" }),
          publishedInstallation(3, "northwind", "Organization", { suspended_at: "2026-12-01T10:00:00Z" }),
        ],
      }),
    );

    expect(await list("ghu_token")).toEqual([
      { account: "octocat", repositories: "all" },
      { account: "acme", repositories: "selected" },
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url.pathname).toBe("/user/installations");
    expect(asked[0]!.authorization).toBe("Bearer ghu_token");
  });

  it("are read from every page", async () => {
    const all = Array.from({ length: 101 }, (_, index) => publishedInstallation(index + 1, `organization-${index + 1}`, "Organization"));
    const { list, asked } = gitHubAnswering((page) => Response.json({ total_count: 101, installations: all.slice((page - 1) * 100, page * 100) }));

    expect(await list("ghu_token")).toHaveLength(101);
    expect(asked).toHaveLength(2);
  });

  it("are refused with a token GitHub no longer accepts", async () => {
    const { list } = gitHubAnswering(() => Response.json({ message: "Bad credentials", status: "401" }, { status: 401 }));

    await expect(list("ghu_token")).rejects.toThrow(ActivityAccessRefused);
  });

  it.each([
    ["GitHub fails", () => Response.json({ message: "Server Error" }, { status: 502 })],
    ["GitHub cannot be reached", () => Promise.reject(new TypeError("fetch failed"))],
  ])("are unavailable when %s", async (_, answer) => {
    await expect(gitHubAnswering(answer).list("ghu_token")).rejects.toThrow(ActivityUnavailable);
  });
});
