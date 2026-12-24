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

## A revoked app's old access token worked again after it reconnected

- Symptom: found in review before release. After a user revoked an app and connected it again, an access token from before the revoke was accepted at `/mcp`, now at the new access level.
- Cause: MCP access tokens are JWTs that `requireMcpAuth` checks by signature alone, so marking them revoked in `oauth_access_tokens` changes nothing. The only refusal was the missing `connected_apps` row, and reconnecting brings that row back. The first test missed it, because `connect()` in `mcp.test.ts` registers a new client each time, so the "same" app was a different one.
- Fix: a token is served only when it was issued at or after its app was connected (`iat` against `connected_apps.connected_at`, to the second). Tests that reconnect an app use `reconnect(provider, ...)`, which keeps the same client.

## Two confirms of the same Harvest account imported everything twice

- Symptom: found in review of the first build of the Harvest import. Two staged imports of one account, confirmed at the same time (two tabs), both inserted every client, project, task and time entry, and the second silently overwrote the mapping of imported records.
- Cause: `confirmImport` planned which records are new from the imported records it could see, then wrote. Each transaction planned before the other had committed, so both saw nothing imported. The upsert on `imported_records` hid the clash instead of failing.
- Fix: `confirmImport` takes an advisory transaction lock per workspace before it reads the staged import and plans, so a second confirm plans against what the first wrote; the imported records are inserted without an upsert, so a clash fails. The test confirms five staged imports at once: with two, the race lost often enough to pass without the lock.

## A Harvest token without admin rights was reported as refused

- Symptom: found while building the rates and billability of the Harvest import. With the token of a Harvest member, the import answered "Harvest did not accept this token and account id", although the token was valid.
- Cause: the first build fetched `/clients`, `/projects` and `/tasks`, which Harvest serves only to administrators and managers; a member gets 403, which Huygen reads as refused credentials. The fake Harvest in the tests served those lists to every token, so nothing failed.
- Fix: Huygen reads `access_roles` from `/users/me`. An administrator's token fetches the whole account with everyone's time; any other token fetches only what Harvest shows it: `/users/me/project_assignments` and its own time entries, whose projects and clients also bring the archived ones. The member account of the fake Harvest in `packages/api/test/harvest.test.ts`, and the one in the end to end fake services, serve only the paths a member can read.

## A reconnect test failed in CI with "code verification failed"

- Symptom: on PR #230, `mcp.test.ts` > "asks the user again when an app's token has no connection behind it" failed twice in CI with `OAuthError: code verification failed` (`invalid_grant`) in `reconnect`, and passed every time locally.
- Cause: after `connect()` the MCP client opens its standalone `GET /mcp` stream in the background, without `connect` waiting for it. The client was never closed and shares its OAuth provider with the reconnect. Under CI load that GET reached the server only after the test had removed the connection, got a 401, refreshed with the dead refresh token and started its own authorization, which saved a new code verifier into the shared provider. The reconnect then sent its authorization code with the other flow's verifier. A 100 ms delay on that GET in `fetchInProcess` reproduces it locally every time.
- Fix: tests that reconnect an app close its first client before they change the server (`connectAndClose` in `mcp.test.ts`), and `fetchInProcess` in `mcp-client.ts` rejects an aborted request before and after the in-process call, as a real `fetch` does, so a closed client never reaches the server or its provider again.

## An error in the instrumentation hook did not stop `next start`

- Symptom: while building `SIGN_UP`, starting the built app with `SIGN_UP=closed` logged "Failed to prepare server" with the message from the check, but the process kept running and listening on its port.
- Cause: Next catches an error thrown by `register()` in `instrumentation.ts`, logs it and serves on. A container or `pnpm start` would look up while every request failed.
- Fix: the check in `apps/web/lib/start-check.ts` prints the message and calls `process.exit(1)`. `instrumentation.ts` imports it only when `NEXT_RUNTIME` is `nodejs`, so the Edge build does not warn about `process.exit`.

## A password reset link could point at a host the requester chose

- Symptom: in review of PR #264, a reset requested with `X-Forwarded-Host: evil.example` for someone else's address made Huygen send that person a real email whose link carried a valid token to `https://evil.example/reset-password/<token>`. One click handed the token over, and with it the account.
- Cause: the link was built with `appUrlOf(request)`, which falls back to the `x-forwarded-host` and `x-forwarded-proto` of the request when `BETTER_AUTH_URL` is left out. That fallback is fine for answers to the same caller, such as the MCP address, but not for a link mailed to someone else by a request that needs no session.
- Fix: password reset uses only `BETTER_AUTH_URL` and is not available without it (`systemEmailSetUp` in `packages/domain/src/identity/identity.ts`). `packages/api/test/password-reset.test.ts` checks that a forged host never reaches the link. A link in an email to another person is built from configuration, never from the request.

## A mail scanner used up the link to confirm an address

- Symptom: in the acceptance of spec 9 on a staging copy of the hosted version, an address at a Google Workspace domain was confirmed 14 seconds after the email arrived, by a request without a browser session. When the person followed the link, the page said it had expired or had already been used, and they did not land in their workspace.
- Cause: the page confirmed by itself as soon as its script ran. Mail providers and company filters (Google Workspace, Outlook Safe Links) open links in a headless browser that runs scripts, so the scanner confirmed and got the session. A second confirm of a valid link got no session from Better Auth and was reported as an expired link.
- Fix: the page confirms only when the person presses "Confirm and sign in", and a valid link for an address that is already confirmed answers 409 with "already confirmed, sign in" instead of 410. `apps/web/e2e/email-confirmation.spec.ts` opens the link in a second page without pressing the button and checks that signing in is still refused. A link in an email must never change anything on opening, even when the change happens in the page's script.

## Two first sign ups with Google could both get in under SIGN_UP=first

- Symptom: found in review of the Google sign in. Under `first`, two people who came back from Google at the same moment on a new server could both become owners of a workspace of their own.
- Cause: Better Auth creates the user of an OAuth callback in its own transaction, and the `user.create.before` hook runs on another connection before it. The check that no account exists there cannot take the advisory lock that the password sign up holds while it writes, so two callbacks both pass it before either user is written. A test without a pause after the token exchange did not show it: the two callbacks ran one after the other.
- Fix: `user.create.after`, which runs after the user is committed, takes the same lock and removes the new user with `sign_up_closed` when an earlier account exists. The fake Google can hold its token answers until several callbacks asked (`answerTogether`), and `google-sign-in.test.ts` uses it for the race.

## A moment of trouble at Google would have disconnected every calendar

- Symptom: found in review of the Google calendar suggestions. When refreshing a calendar's access token failed for any reason, such as a timeout or a 503 from Google, Huygen wiped the stored tokens and showed the calendar as disconnected, so the user had to connect it again.
- Cause: the first build refreshed through Better Auth's `getAccessToken`, which turns every refresh failure, a revoked grant and a network error alike, into the one error `FAILED_TO_GET_ACCESS_TOKEN`. Huygen treated that error as a grant that no longer works.
- Fix: `connectedCalendarOf` in `packages/domain/src/identity/calendar-connections.ts` (then `googleCalendarOf`) refreshes the token itself. Only Google's `invalid_grant` forgets the tokens and shows the calendar as disconnected; any other failure answers that the calendar could not be reached, and the calendar stays connected. The fake Google can take its refreshes down (`takeRefreshesDown`), and `calendar-connections.test.ts` checks that the calendar stays connected then.

## A Microsoft calendar would have stopped refreshing, and would not have connected at all

- Symptom: found while building the Microsoft calendar suggestions. Connecting came back with `unable_to_link_account`, and in the fake a calendar showed as disconnected after its second refresh.
- Cause: Better Auth links an account from a generic OAuth provider only when the provider is trusted or its email address is verified. Google says `email_verified`; Microsoft's ID token has no such claim, and `microsoft-calendar` was not among the trusted providers. And Microsoft hands out a new refresh token with each refresh and may stop accepting the old one, while Google keeps the first; Huygen stored only the access token of a refresh.
- Fix: the calendar providers are trusted for linking (`better-auth.ts`; linking still needs the same email address as the Huygen account, and a calendar provider cannot sign in), and a refresh stores the refresh token it gets back. The fake Microsoft rotates its refresh tokens, and `calendar-connections.test.ts` refreshes a calendar several times in a row.

## The fake Google and the fake Microsoft could not both answer in one test

- Symptom: found while testing account deletion with both calendars connected. With `fakeGoogle()` and `fakeMicrosoft()` active together, every token request failed with `RangeError: Maximum call stack size exceeded`, and no calendar connected.
- Cause: each fake spied on `globalThis.fetch` with `vi.spyOn` and passed other requests on to the `fetch` it saw at creation. Spying on a function that is already a spy returns the same spy, so the second fake replaced the first fake's answers and passed requests on to itself.
- Fix: the fakes in `packages/domain/test/fake-sign-in-providers.ts` put a `fetch` of their own in place and pass every other request on to the one before them, so they chain; `restore` puts that one back. Restore them in the reverse order of creating them.

## Spec 4 chose its client in a form that was about to be replaced

- Symptom: in CI on the branch for the free plan limits, `apps/web/e2e/spec-4-route.spec.ts` failed twice at its second draft invoice: the draft was not created, and the form said "Choose a client." while the period it had filled in was there.
- Cause: the test went from `/invoices?progress=overdue` to the Invoices link and waited for the heading "Invoices", which the page it was leaving already showed. It chose the client in that old form; then `/invoices` rendered `LocalTodayRedirect`, which replaced it with `/invoices?today=...` and a new form, and the dates were filled in there. Whether it lost the race depended on the speed of the server; the extra app server for the free plan spec is the likely reason CI became slow enough.
- Fix: after clicking a link to a page with the same heading, a test waits for the URL it lands on before it fills in a form, as `finaliseInvoice` now does with `toHaveURL`.

## The price in a Stripe event is in the wrong currency for most buyers

- Symptom: found while building the webhook of spec 10. The subscription in a `customer.subscription.updated` event carries its price with `unit_amount` in the default currency of the price, USD, while a buyer in the eurozone pays in EUR, so the plan page would have shown dollars to someone who pays in euros.
- Cause: the prices of the hosted version are in USD with a EUR option, and Stripe returns `currency_options` of a price only when it is expanded, which a webhook payload never is.
- Fix: the webhook only takes the event id, the subscription id and the workspace from the event, and the billing port reads the subscription from Stripe with `expand[]=items.data.price.currency_options` (`readSubscription` in `packages/api/src/stripe.ts`). The price per member is the one in the currency of the subscription, or none.
- Also: reading the subscription only keeps the stored state right when events arrive out of order if the read happens after the lock on the workspace row. Stripe delivers events in parallel; read before the lock, an event that read `active` could write it over a deletion that was stored meanwhile (found in review of PR #293). `keepSubscription` locks, checks the event id, and then reads; `subscription.test.ts` holds the first read back to check it.

## A paying workspace would have hit the limits of the free plan

- Symptom: found while merging the limits of the free plan (#292) into the Stripe checkout branch. Both merged without a conflict in `planIn`, but a workspace whose free access had ended would have been refused a third client while it paid.
- Cause: the limits were built before subscriptions were stored, so `planIn` passed `subscriptionStatus: null` to `planOf` as a stand in. Nothing failed once the subscription columns existed: the stand in stayed and quietly meant "never paid".
- Fix: `planIn` reads `subscription_status` with the free access date, and `free-plan-limits.test.ts` checks that a paying workspace past its free access can add a third client. A stand in for data that a parallel ticket adds needs a test that fails when the data arrives, or it outlives its reason.

## The plan page crashed once the owner had a subscription

- Symptom: found by the verifier of #279 in `next build` plus `next start`. The plan page answered 500 for an owner with a subscription, and while a payment was past due every page did, with `Functions cannot be passed directly to Client Components`. All unit and API tests passed.
- Cause: a review tidy-up passed the whole `texts` object of the plan to the `PortalButton` client component. That object holds functions, such as `price` and `endsOn`, and React cannot serialise those to the browser. The unit tests only test the text functions and helpers and never render a page. The e2e tests could not reach a page with a subscription, because the Stripe adapter always talked to `api.stripe.com`.
- Fix: a client component gets only the strings it shows, as `CheckoutButtons` and `PortalButton` now do. `STRIPE_URL` points the adapter at a fake Stripe in `apps/web/e2e/fake-services.ts`, and `plan.spec.ts` renders the plan page with a subscription, with a cancellation and with a past due payment. With the old prop those three tests fail with the same error.

## An invited person typed their password into the sign up form

- Symptom: in CI on a pull request that changed only documents, `apps/web/e2e/several-workspaces.spec.ts` failed twice in a row at "an invited person with an account signs in through the link": after a wrong password no error showed within 5 seconds. The same code had passed hours earlier. The trace showed no sign in request at all, and an empty password field.
- Cause: the same race as in the spec 4 lesson above. The invitation page first shows the sign up form, which has the same "Email address" field with the invited address as the sign in form. The test clicked "Sign in to join" and waited for that field to hold the address, which the form it was leaving already did. In the failed run the password was typed 15 ms after the switch started and went into the old form; the sign in form came up empty 65 ms later, and the browser's own check on the required field stopped the submit without a request or an error.
- Fix: the test waits for the "Sign in and join" button, which only the sign in form has, before it types. After a click that swaps one view for another, a test waits for something only the next view has: its URL, or an element the view it leaves does not show.

## Tests of the API timed out on a slow CI runner

- Symptom: in CI on the pull request for activity suggestions (#321), one test in `packages/api/test/mcp-invoicing.test.ts` failed with "Test timed out in 5000ms". The branch did not touch it, and it passed locally on the same commit. Two tests in `mcp-reading.test.ts` had failed the same way the day before, on the branch of #279.
- Cause: Vitest gives a test 5 seconds unless told otherwise. A test of the API signs up, connects an app over OAuth and makes an invoice against a real Postgres, while `pnpm check` runs the suites of the other packages on the same runner. The tests of `mcp-invoicing.test.ts` take about 2 seconds each there, and that run was slow as a whole: the `db` suite, which the branch hardly affects, took 92 seconds instead of the 61 to 83 of seven other runs.
- Fix: `testTimeout` is 20 seconds in `packages/api/vitest.config.ts`. A test that hangs still fails. Before rerunning a job that timed out, compare the durations of the other suites with a green run: when those are slower too, it is the runner and not the test.

## Allowing a different address on linking also loosened the calendar

- Symptom: while building #311, turning on `accountLinking.allowDifferentEmails` so people can link Google, Microsoft or GitHub of another address from the profile would also have let a calendar connect for an account of another address, which spec 11 forbids.
- Cause: Better Auth's account linking options are global. They apply to the social providers and to the calendar providers of the generic OAuth plugin alike; there is no per provider switch.
- Fix: the same-address rule for calendars moved into `user.validateUserInfo` (`providerUserInfoCheck` in `packages/domain/src/identity/social-sign-in.ts`), which refuses a `link-account` of a calendar provider whose address is not the user's own. `calendar-connections.test.ts` still expects `email_does_not_match`. Before changing an `accountLinking` option, check what it does to the calendar providers too.

## Two requests at once would have disconnected GitHub

- Symptom: found while building #316, before it could happen. Two requests of one user that both found an expired GitHub token, such as two open tabs, would have shown the connection as disconnected, although nothing was wrong with it.
- Cause: GitHub ends a refresh token the moment it is used and gives a new one. The calendar code refreshed without a lock, so the second request would have sent the refresh token the first had just used, got `bad_refresh_token` and deleted the tokens the first had just stored. GitHub also answers a refused refresh with status 200 and an `error` in the body, so the status alone says nothing.
- Fix: `readThroughConnection` in `packages/domain/src/identity/provider-connection.ts` refreshes under a lock on the account row and first looks whether another request refreshed meanwhile. The calendars go through it too. A new provider connection uses it instead of a refresh of its own.

## Every test with a database failed halfway a run on the factory server

- Symptom: while building #317, about 500 tests each of the `domain` and `api` suites failed in one run, and all browser tests failed at signing up with a 500. The temporary Postgres answered `could not open shared memory segment "/PostgreSQL.…": No such file or directory`. The same tests passed before and after.
- Cause: the shared memory of running databases disappeared from `/dev/shm`. Most likely systemd removed it: `RemoveIPC` in `logind.conf` is on by default and removes the shared memory of a user when their last login session ends, also while their background processes still run. The number of login sessions on the server dropped during the run. That it was systemd was not seen in a log.
- Fix: run the tests again; a new database gets new shared memory. To prevent it, an administrator of the server runs `loginctl enable-linger` for the user the factory runs as, or sets `RemoveIPC=no`. When many unrelated tests fail at once, look for this message before looking at the code.

## A test expected an address the page leaves at once

- Symptom: in CI on PR #335, which does not touch invoices, `apps/web/e2e/invoices.spec.ts` failed once at deleting a draft: it expected an address ending in `/invoices` and kept seeing `/invoices?today=2026-12-22`. It passed 10 out of 10 times locally.
- Cause: after the deletion the app goes to `/invoices`, where `LocalTodayRedirect` replaces the address with `/invoices?today=...`. The expected address exists only between those two steps, so the test passed only when Playwright happened to look in between.
- Fix: the test waits for the address with `today`, as `spec-4-route.spec.ts` does. For a page that renders `LocalTodayRedirect`, a test expects the address it ends on, never the one before it.

## A hook of the plugin ran the prompt as shell code in an older Claude Code

- Symptom: in review of PR #349, a prompt with `$(touch file)` in Claude Code 2.1.138 created the file. Nothing was reported, and Claude Code showed `SessionEnd hook [sh] failed`.
- Cause: the hooks had `"command": "sh"` with the script in `"args"`. Claude Code knows `args` since 2.1.139; an older version ignores it and starts a bare `sh`, which reads the hook's input, with the prompt and the output of tools in it, as a script. The tests started the command with its `args` themselves, so they never saw this.
- Fix: the whole command is in `command`, with the path of the script in double quotes, and the tests run it through `sh -c` as Claude Code does. A hook never has a bare interpreter as its `command`: a field that an older version ignores must not change what is executed.

## The type check failed because a build emptied its folder

- Symptom: in CI on PR #353, `@huygen/web#typecheck` failed with `error TS6053: File '…/apps/web/.next/types/validator.ts' not found`, and the same for `cache-life.d.ts`. The branch changed no build or TypeScript configuration.
- Cause: `pnpm check` lets Turborepo run the type check and `next build` of the web app at the same time. The type check ran `next typegen`, which writes to `.next/types`, and then `tsc`, which first lists the files there and reads them later. `next build` empties `.next` when it starts and writes the types again a moment later. When that falls between the listing and the reading, the files are gone. Locally, one of ten type checks next to a build that started at different moments failed too, with `Cannot find module './routes.js'` in `validator.ts`.
- Fix: the type check has its own folder. `NEXT_OUTPUT=typecheck` makes `next typegen` write to `.next-typecheck`, and `tsconfig.typecheck.json` reads only that and leaves out `next-env.d.ts`, which the build and `next typegen` both write. The build still reads that file, which can then point at the types in `.next-typecheck`; six builds next to a type check all passed. Two tasks that Turborepo may run at once never share a folder that one of them empties.

## The 2 second limit of the plugin's script failed on a slow runner

- Symptom: in CI on PR #354, which did not touch the plugin, "costs a prompt at most 2 seconds and no error when it does not answer" measured 2130 ms. With 12 busy processes on the factory server's 2 cores it failed the same way, at 2310 ms.
- Cause: two things. `curl` got a fixed 1.5 seconds, but the limit covers the whole script, so starting programs and asking git had to fit in the 0.5 seconds left. And the test replaced `date` with a Node script in every run, also when no time was shifted, which alone added about 450 ms on the busy server that the real script never costs.
- Fix: `curl` waits 1.2 seconds for every event, as it already did for a session end, and the test puts its own clock in the `PATH` only when it shifts the time. The limit stays 2000 ms for the whole run. On the same busy server the prompt test then took about 1600 ms. A limit on a whole script leaves room for everything before its longest wait, and a test that measures time runs the real programs, not slower stand-ins.

## Two hooks at once both sent the first sign of life

- Symptom: on the factory server, "are sent once when many tools finish at the same time" in `packages/claude-code-plugin` failed in about 1 of 20 runs with two reports instead of one.
- Cause: the script took the hook whose `mkdir` succeeded as the only winner. The `mkdir` of uutils, which Ubuntu 26.04 ships, can succeed for more than one process at the same moment: in 18 of 400 rounds of six at once. The slow stand-in for `date` in the test had mostly hidden it.
- Fix: the script claims with a file the shell creates under `set -C`, which had one winner in all 400 rounds. A script for machines of others does not use `mkdir` as a lock.

## ical.js could hang on a rule, miss a removed occurrence and name a wrong day

- Symptom: found while building the calendar feed reader, before release. A rule that never matches, such as `FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30`, never returns from ical.js 2.2.1. Its `RecurExpansion` also skips at most one `EXDATE` per occurrence, so after a repeated or unmatched `EXDATE` a removed occurrence can come back. And 15,000 events in a zone the feed does not define took over 12 seconds. `FREQ=MONTHLY;INTERVAL=48;BYDAY=5MO` from a February without a fifth Monday never returns either, and that one hangs while the iterator is made. A huge `INTERVAL` or `DURATION`, such as `FREQ=HOURLY;INTERVAL=9999999999999999`, is worked away day by day in one call, so no check between steps ever gets a turn. Found in review: a yearly series on 29 February fell on 1 March in other years, `FREQ=MONTHLY` with `BYMONTH` ignored its interval, and a negative `BYMONTHDAY` was missed in some rules.
- Cause: the loop in `RecurIterator.next()` stops by itself only for monthly and yearly rules. For a zone it does not know, a component with a parent goes through all parts of the calendar again for every time it reads.
- Fix: the reader in `packages/api/src/calendar-feed.ts` uses ical.js to parse and to step through a rule only. `BoundedIterator` in `calendar-feed-series.ts` stops a rule after its steps, after a second, or once it is past the asked range, by overriding `check_contracting_rules` and `increment_month`, and `withIntervalUpTo` and `longestEventInSeconds` bound the numbers of the feed before ical.js sees them, so a single rule costs at most its own series; only a feed that takes over 5 seconds as a whole is refused. `increment_month` may not stop at the end of the range: ical.js also uses it to look ahead for a fifth weekday, and stopping there lost the other days of `BYDAY=4WE,5MO`; the tests "ends for the rule" and "keeps the other events" guard this when ical.js is upgraded. `EXDATE` and `RECURRENCE-ID` are matched in our own sets, `dayTestOf` checks the month, the day of the month and the interval in years, series without a `COUNT` start near the asked range, and events are read apart from their calendar. Do not call `ICAL.Event.iterator()` or `RecurExpansion` on a calendar from outside. A change to the stepping is compared with python-dateutil on random rules, starts on days 29 to 31 included.

## A calendar link that was too large was reported as unreachable

- Symptom: while building the reader of calendar links, an answer that never ended came back as "failed" instead of "too large". After a first fix, verification found that a gzip answer of 100 KB that decompresses to 100 MB came back as "too slow" after 10 seconds, while one of 60 KB gave "too large" at once.
- Cause: the reader waited for `pipeline` after it had stopped at 5 MB. `pipeline` can reject with the `ECONNRESET` of the connection it closes instead of the error thrown, and over TLS with input still unread it never settles at all, although every stream is closed. Over plain HTTP the same code settles, so an experiment without TLS did not show it.
- Fix: `textWithinLimit` in `packages/api/src/calendar-link.ts` reads the answer itself, returns as soon as it passes the limit and closes the connection without waiting for it. The tests serve an endless answer and a small answer that decompresses to 100 MB, over TLS.

## One long line in a calendar feed held up the server

- Symptom: found in review of #362, before release. A feed with one line of parameters, `X;A=b;A=b...:v`, took ical.js 2.2.1 4.6 seconds to parse at 1 MB and over 25 seconds at 2 MB, while Huygen reads feeds up to 5 MB. Parsing is synchronous, so nobody else got an answer meanwhile, and the 10 seconds of the reader had passed already.
- Cause: the time ical.js takes for the parameters of one line grows with the square of its length. Long values, folds, many lines and nesting were measured too and grow in proportion.
- Fix: `linesWithinLimit` in `packages/api/src/calendar-feed.ts` unfolds the feed and leaves out lines above 64 KB before ical.js sees them. A limit on the size of an input does not limit the time to parse it: measure a parser on hostile input of the largest size allowed.

## One event in a calendar feed made every suggestion fail

- Symptom: found while building #363, before release. With an event whose `UID` had 5,000 characters or whose title had a NUL character in the feed, the suggestions or approving one answered 500.
- Cause: Postgres stores no NUL character in a text and refuses an index entry above about 2,700 bytes. The id of an event is part of the primary key of `calendar_decisions` and, for a series, of `calendar_choices`. Google and Microsoft bound their ids, a feed does not.
- Fix: `packages/api/src/calendar-feed.ts` leaves NUL characters out of texts and leaves out an event with a `UID` above 500 characters. A text from outside gets its limits where it enters, before it becomes part of a key.

## One damaged line in a calendar feed refused the whole calendar

- Symptom: a feed with one line such as `RRULE:FREQ=FOO` or `SUMMARY Test` in one event was refused as "not a calendar", so the user got no suggestions at all.
- Cause: `ICAL.parse` throws at the first line it cannot read and gives nothing of the rest, while a time that cannot be read only throws when that event is read.
- Fix: when a feed as it is gives no calendar, `packages/api/src/calendar-feed.ts` tries each line by itself, replaces one that ical.js cannot read with a marker property and parses again. An event with the marker gives no events of its own, and a time zone with it is set aside. Do not drop the damaged event before the series are worked out: when it changes one occurrence of a series, the original occurrence would come back. A feed with over 10,000 such lines is refused, because every one costs a thrown error: a million took 13 seconds.
- Found in review: checking the lines of every feed, also of one that ical.js reads, lost events of feeds that were read before. ical.js forgives more than a check of single lines does, such as an indented line after an empty line or text folded onto `END:VEVENT`. So parse first and look for damage only when that fails. Comparing the new reader with the one on `main` on random feeds showed this; the tests written by hand did not.

## A constant next to the texts broke the build of the profile

- Symptom: found while building #365. Unit tests, typecheck and lint passed, but `next build` failed on the profile with `the chunking context (unknown) does not support external modules (request: node:net)`.
- Cause: the client component `calendar-links.tsx` imported only types from `calendar-link-texts.ts`, which imports `@huygen/api`. Importing a constant from it as well pulled the whole API into the browser bundle.
- Fix: the constant has a module of its own, `apps/web/lib/calendar-guide.ts`. A client component imports only types from a module that imports `@huygen/api`; run `next build` after adding an import to one.

## Times on the profile were in the server's time zone after a reload

- Symptom: a calendar link added at `21:05` in Amsterdam showed `20:05` after a reload of the profile on the hosted version, whose server runs in UTC. The times of machines did the same.
- Cause: a client component is rendered on the server too, in the server's time zone. `suppressHydrationWarning` on the element silences the difference but does not repair it: React keeps the text of the server until the element renders with another text.
- Fix: `LocalMoment` in `apps/web/lib/local-moment.tsx` renders nothing on the server and the time in the browser, with `useSyncExternalStore`. `apps/web/e2e/profile-times.spec.ts` runs the browser in a time zone 14 hours from UTC and compares the times before and after a reload; without a time zone of its own the browser has that of the server and the test cannot fail.

## Deleting a project could deadlock with approving suggestions

- Symptom: deleting a project while all suggestions of a day were approved failed with Postgres error 40P01, a 500, although both lock the project row before they change anything.
- Cause: the foreign key of `calendar_choices` and `activity_choices` deletes the choices of a project in the same statement as the project. An approval can hold such a choice, because it just moved it to another project, while its next hour still needs the lock on the deleted project.
- Fix: everything that remembers a choice goes through `asUserRemembering`, which takes a shared advisory lock first, and deleting a project takes the same lock alone. `delete-while-in-use.test.ts` puts two use cases halfway each other with `whileFirstIsHalfway`. A cascade takes locks too: count its rows when checking the order of locks.
