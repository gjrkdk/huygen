# Lessons

## PDF fonts failed to load in the Next dev server

- Symptom: in `pnpm dev`, downloading a PDF and finalising returned 500 with `ENOENT: open '/_next/static/media/noto-sans-latin-400-normal.<hash>.woff'`. `next build` plus `next start` worked.
- Cause: Turbopack treats `new URL("<literal path>", import.meta.url)` as a static asset and can rewrite it to a web path. The PDF font registration needs a file path on disk.
- Fix: build the font directory from `fileURLToPath(import.meta.url)` and `path.join`, which Turbopack does not treat as an asset. `invoice-pdf.test.ts` reads both font files from disk.
- Not reproduced: on the fix branch the old code rendered PDFs fine in dev, so the trigger in the reporter's setup was not identified. The fix removes the pattern known to cause it.

## The fake Peppol transport forgot the workspace it had just connected

- Symptom: in `next start` with `PEPPOL_TRANSPORT=fake`, connecting to Peppol showed the workspace as pending, and it never became verified however often the settings were reloaded.
- Cause: Next builds the `/v1` route handler and the server-rendered pages as separate module graphs, so `apps/web/lib/api.ts` held one API, with its own in-memory fake transport, per graph. The browser connected through the route handler's fake; the settings page asked the page's fake, which did not know the company and failed the read.
- Fix: `getApi()` keeps the Peppol transport on `globalThis`, so the route handlers and the pages share one fake. Only the transport is shared: an API kept on `globalThis` would outlive hot reloads in `next dev` and hide edits to `packages/api` and `packages/domain`. The end-to-end route of spec 3c (`apps/web/e2e/spec-3c-route.spec.ts`) connects, gets verified and sees a delivery through both.

## Signing up failed once the MCP plugin was on

- Symptom: with the MCP plugin of Better Auth configured, signing up in `next start` stayed on the sign-up page; the server logged a duplicate key on `oauth_resources_identifier_unique` and then `current transaction is aborted` on the next query.
- Cause: `signUp` builds a second Better Auth instance on its own transaction, so the user and the workspace are written together. Every instance with the OAuth provider seeds its protected resource when it starts, so that instance tried to insert the `/mcp` resource inside the sign-up transaction, hit the row the main instance had stored, and the failed insert aborted the transaction.
- Fix: only the instance in `createIdentity` gets the `jwt` and `mcp` plugins (`createConnectableAuth`); the one for the sign-up transaction has none. The end-to-end test `apps/web/e2e/mcp.spec.ts` signs up before it connects a client.
