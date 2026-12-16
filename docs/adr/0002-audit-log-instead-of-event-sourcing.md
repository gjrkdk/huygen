# 2. An audit log instead of event sourcing

Date: 2026-12-03

## Decision

State lives in ordinary tables. Every change to a time entry or an invoice is also written to an append-only audit log. The system is not event sourced.

An import is one change: confirming it writes a single `import.confirmed` record with its source and counts, not one record per client, project, task or time entry it adds. Each record it adds points back to that import through `imported_records.import_id`. Setting the invoice numbering with an import is a change of its own and writes its own `workspace.invoice_numbering_changed` record in the same transaction. Undoing it is one change too: a single `import.undone` record with its source and how many of each kind it removed.

## Why

The requirement is to answer "why is this on the invoice?" and to show who changed what. An audit log answers both. Event sourcing would answer them too, at the cost of projections, replay and a much higher barrier for contributors.
