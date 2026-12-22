# Recorded GitHub answers for activity suggestions

Recorded 2026-12-21 for spec #309. The research note "Turning developer activity into time suggestions" proposes GraphQL queries in "Fetching a member's moments" that had not been run. They were run once here, read only, as the repository owner with a `gh` OAuth token that has the `repo` scope. That is not a GitHub App user token, so what differs for such a token is still open. The sample at the end comes from the public repository gjrkdk/huygen only.

## What was checked

- Query 1, the pull requests a member is involved in with their commits, reviews, comments and timeline events, runs as written. Ten pull requests cost 10 of the 5,000 points per hour.
- Query 2, counts for `involves:` and `reviewed-by:` plus issues with their comments and closing events, runs as written and cost 1 point.
- Query 3, `Commit.history` on a pushed head with `since` and `author`, runs as written and cost 1 point.
- `involves:` matched 90 pull requests over 8 days across all repositories, for an account that runs coding agents. It also matches mentions and assignment, so most of those pull requests hold no moment of the member. `reviewed-by:` matched none. Narrower searches (`author:`, `commenter:`, `reviewed-by:`) or smaller nested pages keep the cost down, because the cost of a search grows with the page sizes it asks for.

## What the adapter has to know

- Logins differ by field for an app. The `author.login` of a pull request opened by a GitHub App is the app's slug (`gjrkdk-factory`), while `author.user.login` of its commits ends in `[bot]` (`gjrkdk-factory[bot]`). Compare the member with each field as that field writes it.
- `Commit.authors` lists the co-authors from the trailers as accounts. A commit with a `Co-Authored-By` trailer for Claude shows a second author with the login `claude`, next to the trailer text in `message`. Either marks the commit as made with an agent.
- The commit that GitHub writes on the default branch when it squashes a pull request carries the time of the merge as its author date. Seen in query 3: the squash commits of pull requests 247 and 249 have the same second as their `MergedEvent`. It is not work of that moment, so it should not count as a commit moment; the merge already is a moment of whoever merged. `PullRequest.mergeCommit` gives its SHA. This was seen for a member who merged their own pull requests; who GitHub names as author when someone else merges was not checked.
- `MergedEvent`, `ClosedEvent`, `ReadyForReviewEvent` and `ReopenedEvent` carry an `actor` and a `createdAt`, so "merged by the member" has its own time. A `ClosedEvent` follows a merge within a second and should not count twice.
- A pull request closed without merging has no `MergedEvent` and `mergedBy` is null.

- Added 2026-12-22 while building #317, run read only on gjrkdk/huygen with the installation token of the factory's GitHub App: the adapter's own queries in `packages/api/src/github-activity-queries.ts`. The cost of query 1 comes from `authors` nested in `commits`. Leaving it out there and asking it for the member's own commits only, by node id, brings all searches together to 9 points at full page sizes, plus 1 for up to 100 commits.
- `Commit.associatedPullRequests` gives the pull request of a squash commit with its `mergeCommit`, so a squash commit is recognized even when no search found its pull request. Its author date can be a second before the `MergedEvent` (pull request 310), so comparing times does not recognize it.
- `ClosedEvent.closer` is empty when a person closed an issue and holds the pull request when a merge closed it.

Not checked: the same queries with a GitHub App user token, including whether a search then needs `is:pr` or `is:issue` and whether the member's private events are returned; anything at Linear.

## Query 1: pull requests

Variables: `q` such as `is:pr involves:LOGIN updated:>=2026-12-14`, and `n`.

```graphql
query($q: String!, $n: Int!) {
  rateLimit { cost remaining }
  viewer { login id }
  search(type: ISSUE, query: $q, first: $n) {
    issueCount
    nodes {
      ... on PullRequest {
        number
        title
        url
        createdAt
        mergedAt
        closedAt
        repository { nameWithOwner isPrivate }
        author { login }
        mergedBy { login }
        commits(first: 100) {
          totalCount
          nodes { commit { oid authoredDate committedDate messageHeadline message author { user { login } } authors(first: 5) { nodes { name user { login } } } } }
        }
        reviews(first: 50) { nodes { author { login } submittedAt state url } }
        comments(first: 50) { nodes { author { login } createdAt url } }
        timelineItems(first: 50, itemTypes: [MERGED_EVENT, CLOSED_EVENT, READY_FOR_REVIEW_EVENT, REOPENED_EVENT]) {
          nodes {
            __typename
            ... on MergedEvent { actor { login } createdAt }
            ... on ClosedEvent { actor { login } createdAt }
            ... on ReadyForReviewEvent { actor { login } createdAt }
            ... on ReopenedEvent { actor { login } createdAt }
          }
        }
      }
    }
  }
}
```

## Query 2: counts and issues

Variables: `involves`, `reviewed` and `issues`, each a search string.

```graphql
query($involves: String!, $reviewed: String!, $issues: String!) {
  rateLimit { cost remaining }
  involves: search(type: ISSUE, query: $involves, first: 1) { issueCount }
  reviewed: search(type: ISSUE, query: $reviewed, first: 1) { issueCount }
  issues: search(type: ISSUE, query: $issues, first: 5) {
    issueCount
    nodes {
      ... on Issue {
        number
        title
        url
        createdAt
        closedAt
        repository { nameWithOwner isPrivate }
        author { login }
        comments(first: 50) { nodes { author { login } createdAt url } }
        timelineItems(first: 20, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
          nodes { __typename ... on ClosedEvent { actor { login } createdAt } ... on ReopenedEvent { actor { login } createdAt } }
        }
      }
    }
  }
}
```

## Query 3: commits of a pushed head

Variables: the repository, the `head` of a push, `since`, and `author` as the node id of the member.

```graphql
query($owner: String!, $name: String!, $head: GitObjectID!, $since: GitTimestamp!, $author: ID!) {
  rateLimit { cost remaining }
  repository(owner: $owner, name: $name) {
    object(oid: $head) {
      ... on Commit {
        history(first: 20, since: $since, author: { id: $author }) {
          nodes { oid authoredDate messageHeadline author { user { login } } authors(first: 5) { nodes { name user { login } } } }
        }
      }
    }
  }
}
```

## Sample answer to query 1

Two of the pull requests returned, with the commits cut to the first and the comments to the first two. Commit messages are cut to their first line and their co-author trailers.

```json
{
  "data": {
    "rateLimit": {
      "cost": 10,
      "remaining": 4966
    },
    "viewer": {
      "login": "gjrkdk"
    },
    "search": {
      "issueCount": 7,
      "nodes": [
        {
          "number": 310,
          "title": "Add research on turning developer activity into time suggestions",
          "url": "https://github.com/gjrkdk/huygen/pull/310",
          "createdAt": "2026-12-21T20:58:29Z",
          "mergedAt": null,
          "closedAt": null,
          "repository": {
            "nameWithOwner": "gjrkdk/huygen",
            "isPrivate": false
          },
          "author": {
            "login": "gjrkdk"
          },
          "mergedBy": null,
          "commits": {
            "totalCount": 1,
            "nodes": [
              {
                "commit": {
                  "oid": "2fcee8b2ebc457626a50c024ef436361b131c044",
                  "authoredDate": "2026-12-21T20:58:25Z",
                  "committedDate": "2026-12-21T20:58:25Z",
                  "messageHeadline": "Add research on turning developer activity into time suggestions",
                  "message": "Add research on turning developer activity into time suggestions\nCo-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>",
                  "author": {
                    "user": {
                      "login": "gjrkdk"
                    }
                  },
                  "authors": {
                    "nodes": [
                      {
                        "name": "gjrkdk",
                        "user": {
                          "login": "gjrkdk"
                        }
                      },
                      {
                        "name": "Claude Fable 5.2",
                        "user": {
                          "login": "claude"
                        }
                      }
                    ]
                  }
                }
              }
            ]
          },
          "reviews": {
            "nodes": []
          },
          "comments": {
            "nodes": []
          },
          "timelineItems": {
            "nodes": []
          }
        },
        {
          "number": 208,
          "title": "Import a CSV with a column mapping",
          "url": "https://github.com/gjrkdk/huygen/pull/208",
          "createdAt": "2026-12-16T00:01:40Z",
          "mergedAt": "2026-12-16T08:56:40Z",
          "closedAt": "2026-12-16T08:56:40Z",
          "repository": {
            "nameWithOwner": "gjrkdk/huygen",
            "isPrivate": false
          },
          "author": {
            "login": "gjrkdk-factory"
          },
          "mergedBy": {
            "login": "gjrkdk"
          },
          "commits": {
            "totalCount": 4,
            "nodes": [
              {
                "commit": {
                  "oid": "6e124cbc29458db510ac0c75133a9c0c861855e5",
                  "authoredDate": "2026-12-15T23:57:42Z",
                  "committedDate": "2026-12-15T23:57:42Z",
                  "messageHeadline": "Import a CSV with a column mapping",
                  "message": "Import a CSV with a column mapping\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>",
                  "author": {
                    "user": {
                      "login": "gjrkdk-factory[bot]"
                    }
                  },
                  "authors": {
                    "nodes": [
                      {
                        "name": "gjrkdk-factory[bot]",
                        "user": {
                          "login": "gjrkdk-factory[bot]"
                        }
                      },
                      {
                        "name": "Claude Opus 5.5",
                        "user": {
                          "login": "claude"
                        }
                      }
                    ]
                  }
                }
              }
            ]
          },
          "reviews": {
            "nodes": []
          },
          "comments": {
            "nodes": [
              {
                "author": {
                  "login": "gjrkdk-factory"
                },
                "createdAt": "2026-12-16T00:15:07Z",
                "url": "https://github.com/gjrkdk/huygen/pull/208#issuecomment-7754305867"
              },
              {
                "author": {
                  "login": "gjrkdk-factory"
                },
                "createdAt": "2026-12-16T00:33:05Z",
                "url": "https://github.com/gjrkdk/huygen/pull/208#issuecomment-7754687532"
              }
            ]
          },
          "timelineItems": {
            "nodes": [
              {
                "__typename": "ReadyForReviewEvent",
                "actor": {
                  "login": "gjrkdk"
                },
                "createdAt": "2026-12-16T08:45:41Z"
              },
              {
                "__typename": "MergedEvent",
                "actor": {
                  "login": "gjrkdk"
                },
                "createdAt": "2026-12-16T08:56:40Z"
              },
              {
                "__typename": "ClosedEvent",
                "actor": {
                  "login": "gjrkdk"
                },
                "createdAt": "2026-12-16T08:56:40Z"
              }
            ]
          }
        }
      ]
    }
  }
}
```
