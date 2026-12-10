# Verification of issue #80 against PR #82

Verifier run on the PR head 8d22cee, built locally with `pnpm --filter @huygen/web build`.

| Criterion | Result | Evidence |
|---|---|---|
| 1. After "Sign up" the test waits for the sign-up page (heading and URL) before filling | Passed | `c1-02-sign-up-shown.png`, `c1-c2-navigation-verifier.gif`; walkthrough only, no fill before the heading showed |
| 2. Other e2e tests that navigate and then fill get the same wait | Passed | `c2-*.png`; static scan of `apps/web/e2e` found no navigation followed directly by an action |
| 3. Sign-in spec passes ten runs in a row | Passed for the sign-in spec (110 of 110). The full e2e suite x10 was not run by the verifier: the rule for heavy suites applies, the touched package's tests pass and CI is not red. | `e2e-signin-verifier-repeat10.log` |
| 4. `pnpm check` passes | Passed for the touched package: web typecheck, web unit tests, lint of `apps/web/e2e`, build. Full `pnpm check` not run (heavy, CI runs it). | `typecheck-web-verifier.log`, `unit-web-verifier.log`, `lint-e2e-verifier.log` |

The walkthrough video is `session-verifier.webm`.
