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

### Environment

| Variable                           | What it is for                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | A Postgres of your own instead of the local one                                                                                        |
| `BETTER_AUTH_SECRET`               | Signs session cookies; required in production, a development default is used otherwise                                                 |
| `BETTER_AUTH_URL`                  | The public URL of the app, for example `https://huygen.example.com`                                                                    |
| `VIES_URL`                         | Another address for the VIES check of VAT numbers; the end-to-end tests point it at a fake                                             |
| `PEPPOL_TRANSPORT`                 | The Peppol access point; without it the Peppol actions are hidden and finalising still works. `fake` is for development and tests only |
| `PEPPOL_FAKE_PARTICIPANTS`         | With the fake: the identifiers that are on Peppol, as `scheme:value` separated by commas, such as `0208:0123456749`                    |
| `PEPPOL_FAKE_VERIFIED_AFTER_READS` | With the fake: a connected workspace is verified after this many reads of its status; left out, it stays pending                       |

### Workspace isolation

The migrations create a role `huygen_app` that does not own the tables, and the app runs every query as that role, so row-level security applies to it (ADR 0004). The user in `DATABASE_URL` runs the migrations, so it needs to be allowed to create that role, or the role has to exist already and be granted to it. A new table that holds workspace data gets its policy in its migration with `select isolate_by_workspace('table_name');`; a test fails for a table with a `workspace_id` column that lacks it.

## Test and check

| Command          | What it does                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `pnpm test`      | Unit and use-case tests; each run starts a temporary Postgres                   |
| `pnpm e2e`       | Builds the app and runs the Playwright tests against it and a temporary Postgres |
| `pnpm lint`      | ESLint, including the dependency direction and the rule against comments       |
| `pnpm typecheck` | TypeScript in every package                                                     |
| `pnpm check`     | All of the above plus the build; this is what CI runs on every pull request     |

The first `pnpm e2e` needs a browser: `pnpm --filter @huygen/web exec playwright install chromium`.

## Layout

| Path              | What it holds                                                                    |
| ----------------- | -------------------------------------------------------------------------------- |
| `apps/web`        | The Next.js app: pages, and one route that mounts the API under `/v1`            |
| `packages/api`    | The REST API as a Hono app, its Zod schemas, and the generated `openapi.json`     |
| `packages/domain` | One use-case function per action                                                 |
| `packages/db`     | Drizzle schema, migrations and the local Postgres                                |
| `tooling`         | Shared ESLint configuration                                                      |

Dependencies run `web → api → domain → db`, and the linter fails on an import against that direction. Decisions are in [`docs/adr`](docs/adr).

After changing an endpoint, regenerate the OpenAPI document with `pnpm openapi` and commit it; a test fails while it is out of date. After changing the schema, generate a migration with `pnpm --filter @huygen/db generate`.

## License

GNU Affero General Public License v3.0, see [LICENSE](LICENSE).
