# Evidence for issue #331, PR #333, head 304b5d6

This run: `session.mp4`, `c*-*.png` and `c*.gif` named in the PR description, `verification.log`,
`memory-probe.log`, `c6-first-fetch-requests.txt`, `tests.txt`. Other files are from an earlier run.

GitHub and Linear were replaced at the network level by a local fake with test data;
the product's own readers, OAuth connect, disconnect and account deletion ran unchanged.

`verification.log` has one FAIL line at 13:06:20 ("3 strings with ada's titles"). The measurement was wrong:
approved hours carry the same titles as their note. `memory-probe.log` repeats it with the moment URLs,
which only kept moments have: 0 after 5 minutes.
