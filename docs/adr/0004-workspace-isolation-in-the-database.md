# 4. Workspace isolation in the database

Date: 2026-12-03

## Decision

Every table that holds workspace data has a `workspace_id`, a row-level security policy on it, and `FORCE ROW LEVEL SECURITY`. The application connects with a role that does not own the tables and sets the workspace for each transaction. References between workspace tables are composite foreign keys on `(workspace_id, id)`, because foreign keys are not checked against row-level security. The filter in the queries stays; the database is the second net.

## Why

A leak between workspaces is the worst failure this product can have, and adding row-level security to an existing schema is far more expensive than starting with it.
