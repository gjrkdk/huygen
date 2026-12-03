# Huygen

Open-source time tracking and invoicing for agencies and consultancies that bill by the hour. Hours become an invoice in one step, agents can use it through MCP, and the price is fixed. Named after Christiaan Huygens, who made the minute measurable.

Read @docs/context.md for product context and scope. It is in Dutch and will be replaced by English documents before the repository goes public.

## Working agreements

- Everything is in English: code, identifiers, product (UI, URLs, docs), repository documents, issues, specs, pull requests and commit messages. The only exceptions are `docs/context.md` and the conversation with Robin in Claude Code, which are in Dutch.
- No comments in code: names and structure explain what the code does.
- DDD, DRY, KISS, YAGNI.
- Amounts are integers in cents with a currency code, never floats.
- Every table belongs to a workspace.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of gjrkdk/huygen. See `docs/agents/issue-tracker.md`.

### Triage labels

Standard labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single context: `CONTEXT.md` and `docs/adr/` in the root. See `docs/agents/domain.md`.
