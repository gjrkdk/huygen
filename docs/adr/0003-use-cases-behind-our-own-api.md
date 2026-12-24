# 3. Use cases behind our own API, in a modular monolith

Date: 2026-12-03

## Decision

Huygen is a modular monolith with three contexts, each given the depth it deserves:

- **Billing** (invoices) is the core. It is written as a functional core with a thin shell: an invoice's status is its own type (a draft is not a final invoice), the rules are pure functions, and one function loads and one function saves a whole invoice.
- **Tracking** (time entries, project and task rates) is supporting. Its actions validate and write; no rich model.
- **Identity** (workspaces, members, roles) is generic and bought: Better Auth, reached through one function of our own that also does our own role check.

Every action is one use-case function in `packages/domain`. The REST API in `packages/api` is a Hono app that calls those functions and imports nothing from Next.js. The web app mounts it under one route handler and is itself a client of that API. There are no server actions. The MCP server, when it comes, is another thin layer over the same use cases.

Contexts reach each other through their functions, not their tables: Billing asks Tracking to claim time entries for an invoice line. That claim and the invoice line are written in one database transaction; there are no domain events and no eventual consistency inside the application. Work that must happen after a commit (sending mail, webhooks) will be queued in the same transaction, on pg-boss behind our own interface.

The dependency direction is `web → api → domain → db` and is enforced by a lint rule, not by this document.

## Why

Two studies are in `docs/research/`: how twelve comparable open-source products are built, and an adversarial review of our first proposal.

- Ten of the twelve keep business logic in a layer outside the web layer; formal DDD is rare, one function per action per domain folder is what works.
- Products that put logic in Next.js-specific paths moved it out later (Documenso, Midday, Formbricks). One had the invoice logic three times, for UI, REST and MCP.
- The UI as a client of the product's own API is the most common shape, and for an agent-first product it guarantees that whatever the UI can do, an agent can do.
- A classic rich aggregate without a heavy ORM tends to decay into an anemic model with services; a functional core does not.

## Consequences

Decided now, built when their spec comes: invoice numbers from a counter row taken when an invoice is finalised, never from a sequence; immutability of final invoices enforced in the database; `/v1` in the API path and idempotency keys; migrations behind an advisory lock.

## Amendment, 9 December 2026: rates belong to Tracking

The first version put rates in Billing. Rates live in Tracking instead. A rate is copied onto a time entry when the entry is recorded, and copied again when a new rate covers an uninvoiced entry; Billing only reads that copy when it drafts an invoice. Keeping rates in Tracking means only Tracking writes `time_entries`, and a rate with a start date in the past can rewrite the uninvoiced entries it covers in the same transaction, without Billing reaching into Tracking's table.

## Amendment, 10 December 2026: finalised invoices in the database

A finalised invoice, its lines and its stored PDF cannot be updated or deleted, and a finalised invoice cannot exist without its stored PDF; triggers enforce this for every role. Time entries are not guarded there: Tracking keeps them locked, and crediting has to free them. A consequence is that a workspace with a finalised invoice cannot be deleted, which matches the duty to keep invoices for seven years; deleting or exporting such a workspace needs its own decision when that flow comes.

One exception is allowed: a migration that adds a column derived from values the line already holds may backfill finalised lines. It turns the trigger off for that one `UPDATE` and on again in the same transaction, and its test checks that the trigger refuses changes afterwards. Migration `0021_invoice_line_edits` does this for `description`; the stored PDF stays as it was.

A second exception, of 16 December 2026: migration `0060_members_end_and_change` backfills who did each credited time entry, `credited_time_entries.user_id`, from the time entry with the same id. The value comes from another table, but it is a fact about the copied entry that never changes: an entry's member cannot be changed. The migration turns the trigger off and on around that one `UPDATE` in the same way, and its test checks that the trigger refuses changes afterwards. A copy whose time entry was deleted since keeps no person.

## Amendment, 11 December 2026: provider webhooks outside `/v1`

Calls from a provider are not part of the public API, so they are served outside `/v1` and left out of the OpenAPI document: Recommand's webhook is `POST /webhooks/recommand`, mounted by its own route handler in the web app. It needs no session; it accepts only calls signed with the webhook secret, and hands the event to a use case, as every other route does.

## Amendment, 20 December 2026: a read only workspace is refused where a change is audited

A workspace on the free plan above a limit of it is read only (spec 10). Rather than a check in each of the sixty use cases that change something, the check sits where every change already passes: `recordAudit`, in the transaction of the change, so a refused change rolls back with it. The few writes without an audit record call the same `refuseWhileReadOnly` themselves, before anything leaves Huygen: issuing a confirmation code, staging or changing an import, ignoring a calendar or activity suggestion, changing which places activity is never suggested from, choosing a project for a place from an agent session, and emailing an invoice before the email is handed over. Identity marks the actors of a server with billing, so the web app, the REST API and MCP refuse the same way.

The actions that let a workspace get back within the limits, or that keep access safe, call `allowWhileReadOnly` on their transaction, which also covers the audit records they cause further down, such as the timer a removal stops: removing a member, deleting a client or a project, leaving, undoing an import, connecting and revoking an app. Deleting the workspace records no audit and needs nothing. A new use case is refused while read only unless it opts out this way. Machines and their agent events (ADR 0004) are outside this rule: they belong to a user and to no workspace, a report names none, and revoking a machine keeps access safe.

Only a member of the workspace, marked by identity, is checked. A change that no member makes passes: the billing provider keeping the subscription, which is how a workspace starts to pay, and accepting an invitation, whose person is not a member yet. Accepting is refused on the free plan instead, as inviting is, so it cannot take a workspace above its member limit.
