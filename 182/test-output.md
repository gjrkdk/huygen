# Evidence for #182 (PR #203)

```

Running 5 tests using 1 worker

  ✓  1 [chromium] › e2e/mcp.spec.ts:6:1 › a user connects an MCP client with the URL alone and it lists the workspace's clients (10.2s)
[mcp-sdk] OAuth "invalid_grant" — invalidating the stored tokens and retrying authorization. Cause: "invalid refresh token"
  ✓  2 [chromium] › e2e/mcp.spec.ts:41:1 › a user connects an app with read only access, sees it in the settings and revokes it (5.0s)
  ✓  3 [chromium] › e2e/mcp.spec.ts:65:1 › the time list shows which entries came through the REST API or an MCP app, and none for the web app (7.7s)
[mcp-sdk] OAuth "invalid_grant" — invalidating the stored tokens and retrying authorization. Cause: "invalid refresh token"
  ✓  4 [chromium] › e2e/spec-5-route.spec.ts:12:1 › a user connects Claude with full access, it logs time and drafts an invoice, the time list shows where the time came from, and after revoking it is refused (10.0s)
LOG_TIME: [{"type":"text","text":"Logged 2:00 on Website (Acme) on 3 Dec 2026."}]
DRAFT: [{"type":"text","text":"Draft invoice for Acme, 1 Dec 2026 to 31 Dec 2026: draft.\nInvoice date 15 Dec 2026, due 14 Jan 2027.\n1 line, subtotal €191.00, VAT €40.11, total €231.11."}]
[mcp-sdk] OAuth "invalid_grant" — invalidating the stored tokens and retrying authorization. Cause: "invalid refresh token"
AFTER_REVOKE: UnauthorizedError: Unauthorized
  ✓  5 [chromium] › e2e/verify-182.spec.ts:10:1 › verify 182 route with screenshots (9.7s)

  5 passed (51.3s)

real	0m53.242s
user	0m27.904s
sys	0m3.702s

 RUN  v5.1.2 /home/worker/work/huygen/182/packages/api
 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  20:32:25
   Duration  7.67s (import 73%, tests 21%, transform 6%)
API_TSC_OK
 RUN  v5.1.2 /home/worker/work/huygen/182/apps/web
 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  20:33:11
   Duration  628ms (import 41%, tests 25%, worker 17%, transform 17%)
$ next typegen && tsc
Generating route types...
✓ Types generated successfully
WEB_TSC_OK
ESLINT_OK
```
