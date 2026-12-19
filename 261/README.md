# Evidence for #261 (PR #270)

No UI is touched, so there are no screenshots, video or GIFs: the criteria are about workflows and a shell script.

- test-check-health.txt: output of deploy/hosted/test-check-health.sh (exit code 0)
- mutation.txt: the same test against a copy of the script without the retry; it fails, so the test does detect a message after one failure
