# Huygen

Open-source time tracking and invoicing for agencies and consultancies that bill by the hour. Hours become an invoice in one step, agents can use it through MCP, and the price is fixed. Named after Christiaan Huygens, who made the minute measurable.

Read @docs/context.md for product context and scope. It is in Dutch and will be replaced by English documents before the repository goes public.

## Working agreements

- Everything is in English: code, identifiers, product (UI, URLs, docs), repository documents, issues, specs, pull requests and commit messages. The only exceptions are `docs/context.md` and the conversation with Robin in Claude Code, which are in Dutch.
- Never write an en dash (U+2013) or em dash (U+2014) in UI copy, PDF text or code. Use a line break, a comma, a colon or "to". Tests in `apps/web/test` and `packages/api/test` fail on them.
- No comments in code: names and structure explain what the code does.
- DDD, DRY, KISS, YAGNI.
- Amounts are integers in cents with a currency code, never floats.
- Every table belongs to a workspace, except shared reference data such as the ECB rates (ADR 0004).

## Architecture

Decisions are in `docs/adr/`; read them before changing structure.

- `web → api → domain → db`. The web app is a client of the API in `packages/api`; it never imports `packages/db` or `packages/domain`. No server actions.
- One use-case function per action in `packages/domain`, grouped by context: `identity`, `tracking`, `billing`. The API and later the MCP server only call these.
- A context never writes another context's tables; it calls that context's functions.
- A change and its audit-log record are written in the same transaction.
- Workspace data is isolated by `workspace_id` in every query and by row-level security.
- Tests exercise use cases against a real temporary Postgres; nothing mocks the database.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of gjrkdk/huygen. See `docs/agents/issue-tracker.md`.

### Triage labels

Standard labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single context: `CONTEXT.md` and `docs/adr/` in the root. See `docs/agents/domain.md`.
