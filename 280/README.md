# Evidence for #280 (PR #303)

Verified at PR head 56fca3f (the unpushed local commit 39cdfb1 is not part of the PR and was not verified).
No UI: use cases, billing port and Stripe adapter only. Evidence is test output against a real temporary Postgres.

- domain-tests.txt: paid-members, google-sign-in, team-changes (51 passed)
- api-tests.txt: API paid-members, stripe, openapi (24 passed)
- typecheck.txt: tsc of domain and api, exit 0
- Also run: all of packages/domain src/billing and src/identity, 60 files, 879 tests passed.
- Full suite not run; CI jobs are skipped because the PR is a draft.
