# Huygen

Open-source time tracking and invoicing. Working title, early development.

## Requirements

- Node.js 22.18 or later
- pnpm 12 (`corepack enable` picks up the version from `package.json`)

There is nothing else to install: Postgres comes from the `embedded-postgres` package as local binaries.

## Run

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts a Postgres in `.data/postgres`, runs the migrations and serves the app on <http://localhost:3000>. Stopping it with Ctrl-C stops Postgres as well. To use a database of your own, set `DATABASE_URL`:

```sh
DATABASE_URL=postgres://user:password@localhost:5432/huygen pnpm dev
```

Sign up at <http://localhost:3000/sign-up>; every other page, and every `/v1` endpoint apart from `/v1/sign-up` and `/v1/sign-in`, needs a session.

The REST API is served under `/v1`, for example <http://localhost:3000/v1/session>.

A REST client signs in with `/v1/sign-in` and sends the session cookie it gets; there are no separate API tokens, so a client has the role of the person it signed in as. The owner and admins can use every endpoint. A member's client gets what the member sees in the app:

- `GET /v1/clients` answers with the names of the clients only: no address, VAT number, tax treatment, language, currency or invoice email addresses. `GET /v1/projects` and `GET /v1/tasks` answer without rates.
- The time endpoints (`/v1/time-entries`, the week and the timer) work with the member's own time only, without rates or amounts. Asking for the time of someone else with `personId` answers `403` with "Only the owner and admins work with the time of others."; changing or deleting an entry of someone else answers `404`, as if it does not exist.
- Endpoints for invoices, clients, projects, tasks and their rates, the workspace settings, imports and the team (apart from leaving it with `POST /v1/team/leave`) answer `403` with the reason in `error`, such as `{ "error": "Only the owner and admins work with invoices." }`.

A member who is removed from the workspace, or leaves it, loses access to it at once.

### Connect an MCP client

Huygen serves an MCP server at `/mcp`, for example <http://localhost:3000/mcp>. Add that URL to an MCP client such as Claude, Claude Code or Cursor; nothing else is needed. The client registers itself and sends you to Huygen, which asks you to sign in when you are not, and then shows which app asks for access to which workspace. After you allow it, the app acts as you, in that one workspace. The OAuth endpoints are under `/api/auth`. The address clients see is `BETTER_AUTH_URL` when it is set; without it, Huygen takes the address each request came to, from its `x-forwarded-host` and `x-forwarded-proto` headers when present, else its own host. Set `BETTER_AUTH_URL` when the app is reachable under names you do not control, or behind a proxy that passes those headers on from clients unchecked.

How to connect Claude, Claude Code and Cursor, which tools there are, which ones ask for a confirmation and what read only allows: see [Connect an agent](docs/connect-an-agent.md).

### Report agent sessions

This repository is also a marketplace for Claude Code with one plugin, in `packages/claude-code-plugin/plugin`. It reports to your Huygen when sessions run and in which repository, without prompts, answers or code. Install it in Claude Code with `/plugin install huygen --marketplace gjrkdk/huygen`; the address and token it asks for are on your profile. See [Report agent sessions](docs/connect-an-agent.md#report-agent-sessions).

### Environment

| Variable                            | What it is for                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                      | A Postgres of your own instead of the local one                                                                                                     |
| `BETTER_AUTH_SECRET`                | Signs session cookies; required in production, a development default is used otherwise                                                              |
| `POSTGRES_PASSWORD`                 | With `compose.yaml`: the password of its Postgres; left out, `huygen`. Set it before the first start                                                |
| `BETTER_AUTH_URL`                   | The public URL of the app, for example `https://huygen.example.com`; MCP clients connect to it with `/mcp` after it, and password reset links point at it. Left out, the address each request came to, and nobody can reset a forgotten password |
| `SIGN_UP`                           | Who can sign up by themselves: `first`, the default, lets only the first account on the server sign up and everyone after it come in through an invitation; `open` lets anyone sign up, and each new account confirms its email address through a link before it can sign in. `open` needs email: without `EMAIL_TRANSPORT` and `BETTER_AUTH_URL` it stops the app at start. Another value stops the app at start too |
| `HOSTED`                            | `true` on the hosted version of Huygen only: it adds a public home page at `/`, the terms, the privacy statement and the data processing agreement of Bold Innovations BV at `/legal/en/...` and `/legal/nl/...`, a checkbox at sign up to agree to them, links to them on the sign up and sign in pages and in the settings, and, as long as billing is off, a beta notice. Left out or `false`, none of this exists: `/` sends a visitor to sign in and the legal pages answer 404. Another value stops the app at start |
| `STRIPE_SECRET_KEY`                 | The hosted version of Huygen only: with the three below it turns on billing. Every workspace then has a plan, free or paid, with 30 days of the paid plan for free from its creation, and the owner and admins see it under Settings, Plan. On the free plan a workspace has one member, the owner, at most 2 clients and no Peppol sending; inviting, a third client and sending over Peppol are refused with 402, in the app, the REST API and MCP alike. A workspace on the free plan above those limits, for example one whose free access ended with 3 members, is read only for everyone: reading and exporting work, every other change is refused with 402 until the owner upgrades or the workspace is back within the limits by removing members or deleting clients, and every page says so. Removing members, deleting clients and projects that are not in use, leaving, undoing an import, connecting and revoking an app and deleting the workspace keep working. Without all four there is no billing: no plans, no limits, and the plan page answers 404. Some but not all four stops the app at start, naming the ones missing |
| `STRIPE_WEBHOOK_SECRET`             | With billing: the secret Stripe signs its webhook calls with (required)                                                                             |
| `STRIPE_PRICE_MONTHLY`              | With billing: the id of the Stripe price per member per month (required)                                                                            |
| `STRIPE_PRICE_YEARLY`               | With billing: the id of the Stripe price per member per year (required)                                                                             |
| `FREE_ACCESS_DAYS`                  | With billing: the days of the paid plan a new workspace gets for free from its creation; left out, 30. The end-to-end tests set it to 0 for a server whose new workspaces start on the free plan. Anything but a whole number of 0 or more stops the app at start |
| `SIGN_UP_ATTEMPTS_PER_HOUR`         | How many sign up attempts one address may make per hour before Huygen answers 429; left out, 5. The end-to-end tests set it high, because every sign up there comes from the same address. Anything but a whole number of 1 or more stops the app at start |
| `VIES_URL`                          | Another address for the VIES check of VAT numbers; the end-to-end tests point it at a fake                                                          |
| `ECB_URL`                           | Another address for the ECB's 90 day history of euro reference rates, such as a mirror or a fake; left out, the ECB's own                           |
| `STRIPE_URL`                        | Another address for the Stripe API, such as a fake; the end-to-end tests point it at one. Left out, Stripe's own                                    |
| `HARVEST_URL`                       | Another address for the Harvest API v2, such as a fake; left out, `https://api.harvestapp.com/v2`                                                   |
| `PEPPOL_TRANSPORT`                  | The Peppol access point: `recommand`, or `fake` for development and tests only. Without it the Peppol actions are hidden and finalising still works |
| `RECOMMAND_API_KEY`                 | With `recommand`: the API key from the Recommand dashboard (required)                                                                               |
| `RECOMMAND_API_SECRET`              | With `recommand`: the secret that belongs to that API key (required)                                                                                |
| `RECOMMAND_URL`                     | With `recommand`: another address for Recommand; left out, `https://app.recommand.eu`                                                               |
| `RECOMMAND_WEBHOOK_SECRET`          | With `recommand`: the secret Recommand signs its webhook calls with; without it there is no webhook and Huygen reads the status when it is shown    |
| `PEPPOL_FAKE_PARTICIPANTS`          | With the fake: the identifiers that are on Peppol, as `scheme:value` separated by commas, such as `0208:0123456749`                                 |
| `PEPPOL_FAKE_VERIFIED_AFTER_READS`  | With the fake: a connected workspace is verified after this many reads of its status; left out, it stays pending                                    |
| `PEPPOL_FAKE_DELIVERED_AFTER_READS` | With the fake: a sent document is delivered after this many reads of its status; left out, it stays sending                                         |
| `EMAIL_TRANSPORT`                   | How invoices, invitations, password reset links and links to confirm an email address are emailed: `smtp`, or `fake` for development and tests only. Password reset needs it and `BETTER_AUTH_URL`: without either the sign in page has no link to reset a forgotten password. Without it the email section is hidden |
| `EMAIL_FROM`                        | The sending address every email comes from: an invoice with the workspace's name as sender name, a password reset or confirmation link with "Huygen"; required with `smtp` |
| `SMTP_HOST`                         | With `smtp`: the mail server (required)                                                                                                             |
| `SMTP_PORT`                         | With `smtp`: its port; left out, 587. Port 465 connects over TLS, other ports upgrade with STARTTLS when the server offers it                        |
| `SMTP_USER`                         | With `smtp`: the user to sign in with; set it with `SMTP_PASSWORD`, or leave both out for a server without sign-in                                  |
| `SMTP_PASSWORD`                     | With `smtp`: the password of `SMTP_USER`                                                                                                            |
| `EMAIL_DAILY_LIMIT`                 | A cap on the invoice emails one workspace sends per calendar day in UTC; left out, there is no cap. Peppol is not limited                           |
| `EMAIL_FAKE_OUTBOX`                 | With the fake: a folder where every email it would have sent is written as an `.eml` file; left out, it keeps them in memory only                   |
| `EMAIL_FAKE_REFUSED_RECIPIENTS`     | With the fake: addresses separated by commas that it refuses, as a mail server would, so a failed send can be tried                                 |

### Peppol through Recommand

Huygen sends e-invoices through the access point [Recommand](https://recommand.eu). Set `PEPPOL_TRANSPORT=recommand` with an API key and secret from the Recommand dashboard. Every workspace that connects is registered as its own company under that account, to send only: Huygen never registers it to receive, so invoices to it keep arriving where they arrive now. Each company completes Recommand's identity check through the link the settings show. With `PEPPOL_TRANSPORT=recommand` but without `RECOMMAND_API_KEY` or `RECOMMAND_API_SECRET` every request fails with an error that names the missing variables, rather than Peppol being hidden: a half configuration is a mistake to fix, not a choice. To run without Peppol, leave `PEPPOL_TRANSPORT` out.

For status updates without waiting, add a webhook in the Recommand dashboard (or with `POST /api/v1/webhooks`) for all companies, pointing at `https://<your Huygen>/webhooks/recommand`, with a secret of your choice, and set the same secret as `RECOMMAND_WEBHOOK_SECRET`. Huygen refuses calls to the webhook that are not signed with it. Without a webhook Huygen reads the status from Recommand when it is shown.

The contract test against Recommand runs only when `RECOMMAND_API_KEY` and `RECOMMAND_API_SECRET` of a playground team are set, and refuses a team that is not a playground. Sending is tested only when `RECOMMAND_VERIFIED_COMPANY_ID` names a company in that playground that completed its (simulated) identity check:

```sh
RECOMMAND_API_KEY=... RECOMMAND_API_SECRET=... pnpm --filter @huygen/api test recommand-sandbox
```

### Workspace isolation

The migrations create a role `huygen_app` that does not own the tables, and the app runs every query as that role, so row-level security applies to it (ADR 0004). The user in `DATABASE_URL` runs the migrations, so it needs to be allowed to create that role, or the role has to exist already and be granted to it. A new table that holds workspace data gets its policy in its migration with `select isolate_by_workspace('table_name');`; a test fails for a table with a `workspace_id` column that lacks it. The ECB reference rates are the exception: they are shared reference data, the same for every workspace, so their tables have no `workspace_id` and the app may only add to them (ADR 0004). The tables of Better Auth (`users`, `sessions`, the OAuth clients, consents and tokens) have no `workspace_id` either: they belong to a user, and a token names its workspace itself.

## Connect a calendar

How to get suggested hours from iCloud, Proton Calendar, Fastmail, Nextcloud and other calendars with a calendar link: see [Connect a calendar](docs/connect-a-calendar.md).

## Self hosting

To run Huygen on a server of your own with Docker, see [Self hosting](docs/self-hosting.md).

## Test and check

| Command          | What it does                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `pnpm test`      | Unit and use-case tests; each run starts a temporary Postgres                   |
| `pnpm e2e`       | Builds the app and runs the Playwright tests against it and a temporary Postgres |
| `pnpm lint`      | ESLint, including the dependency direction and the rule against comments       |
| `pnpm typecheck` | TypeScript in every package                                                     |
| `pnpm check`     | All of the above plus the build; this is what CI runs on every pull request     |

The first `pnpm e2e` needs a browser: `pnpm --filter @huygen/web exec playwright install chromium`.

### E-invoice validation

CI also validates the e-invoice XML against the official rules, and so does this command, which needs Java 17 or later, `curl` and `unzip`:

```sh
pnpm validate:e-invoices
```

It first runs the generator's tests, which fail when the XML of a case in `packages/domain/src/billing/e-invoice-xml` is out of date, and then validates every case with the [KoSIT validator](https://github.com/itplr-kosit/validator): the files named `xrechnung-*` against the XRechnung 3.0.2 configuration, the others against Peppol BIS Billing 3.0. A fatal rule fails it; the reports are in `.cache/e-invoice-validation/reports`. The validator and the rule files are downloaded into `.cache/e-invoice-validation` at the versions pinned in `tooling/e-invoice-validation/validate.sh` and checked against their SHA-256; they are not in the repository, because their licence does not allow redistribution. The Peppol configuration is KoSIT's release 3.0.21; the rules of Peppol BIS 3.0.22 that Huygen states it follows are the same, as that hotfix changed only documentation. To move to a new release, change its URL and checksum in the script.

## Layout

| Path              | What it holds                                                                    |
| ----------------- | -------------------------------------------------------------------------------- |
| `apps/web`        | The Next.js app: pages, and one route that mounts the API under `/v1`            |
| `packages/api`    | The REST API as a Hono app, its Zod schemas, and the generated `openapi.json`     |
| `packages/domain` | One use-case function per action                                                 |
| `packages/db`     | Drizzle schema, migrations and the local Postgres                                |
| `packages/claude-code-plugin` | The plugin for Claude Code that reports agent events; `.claude-plugin` makes this repository its marketplace |
| `tooling`         | Shared ESLint configuration and the e-invoice validation script                 |

Dependencies run `web → api → domain → db`, and the linter fails on an import against that direction. Decisions are in [`docs/adr`](docs/adr).

After changing an endpoint, regenerate the OpenAPI document with `pnpm openapi` and commit it; a test fails while it is out of date. After changing the schema, generate a migration with `pnpm --filter @huygen/db generate`.

## License

GNU Affero General Public License v3.0, see [LICENSE](LICENSE).
