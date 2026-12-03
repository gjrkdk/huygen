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

The REST API is served under `/v1`, for example <http://localhost:3000/v1/status>.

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
