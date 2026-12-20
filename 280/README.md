# Evidence for #280 (PR #303)

All five criteria concern use cases, the billing port and the Stripe adapter. The PR has no screen to click through, so there is no browser session, video or GIF. Evidence is test output.

Run on the PR branch (56fca3f) with a real temporary Postgres:
- `domain-tests.txt`: paid-members, google-sign-in, team-changes (51 passed)
- `api-tests.txt`: paid-members, stripe, openapi (15 passed)
- `typecheck.txt`: tsc of @huygen/domain and @huygen/api (both exit 0)

The full suite was not run (CI runs it when the PR is ready for review; `gh pr checks` currently shows all jobs skipping because the PR is a draft).
