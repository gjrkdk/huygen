# Evidence for issue #129 (PR #130)

Verified by the verifier against the PR head e1f52b1 on a local app (`pnpm` dev server, fake Peppol transport, fake VIES). Test accounts only.

| Criterion | Result | Evidence |
| --- | --- | --- |
| Credited invoice with a Peppol send history says it cannot be sent again | passed | `criterium-1-credited-with-history.png`, `sessie-belgie.mp4`, `send-transition.gif` |
| Credited invoice without a send history keeps the current message | passed | `criterium-2-credited-without-history.png` |
| XRechnung invoice shows no Peppol recipient notice and does no lookup | passed (see note) | `criterium-3-xrechnung-invoice.png`, `sessie-duitsland.mp4` |
| Tests cover both cases; no en or em dash | passed | `vitest-apps-web.txt`, `pr-checks.txt` |

Note on the XRechnung criterion: the notice is absent and the page does not render the recipient lookup. The lookup call itself happens on the server during rendering and is not visible in the browser. The control request to `/v1/invoices/:id/peppol-recipient` answers 422 for this XRechnung invoice, which confirms the API refuses that lookup for XRechnung.

Files: `results.json` (per criterion), `verify-129.mjs` (the Playwright script that produced the screenshots and videos), `pr-checks.txt` (CI state of PR #130).
