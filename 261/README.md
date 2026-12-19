# Evidence for #261 (PR #270, head 3b31bac)

No UI is touched, so there are no screenshots, video or GIFs.

- `actionlint-ci.txt`: the "Lint the workflows" step of the `hosted` job, which downloads actionlint 1.7.7 and runs it over `.github/workflows`; the step succeeded.
- `test-check-health.txt`: `deploy/hosted/test-check-health.sh` on this server (exit 0).
- `mutation.txt`: the same test against a copy of `check-health.sh` without the second check; it fails (exit 1).
- `pr-checks.txt`: `gh pr checks 270`, all four checks pass.
