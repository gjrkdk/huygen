# 1. One Next.js app on Postgres

Date: 2026-12-03

## Decision

Huygen is a TypeScript monorepo (pnpm, turbo) with a single deployable Next.js app that serves the web UI and hosts the REST API and the MCP endpoint. The API itself is a Hono app in its own package, see ADR 0003. Postgres is the only required dependency, accessed through Drizzle. Authentication, workspaces and roles use Better Auth. Request and response shapes are Zod schemas, from which the OpenAPI document is generated. Invoices are rendered to PDF with `@react-pdf/renderer`. The UI uses Tailwind and shadcn/ui. Background jobs, once needed, run on pg-boss. Tests run on Vitest against a temporary Postgres, with Playwright for the UI.

## Why

Self-hosting must work with one `docker compose up`, so one app container and one database. The alternative, a separate API service next to the web app, makes self-hosting heavier and gives nothing at this size. PDF rendering without a headless browser keeps the image small. The stack matches what most open-source SaaS projects use, which lowers the barrier for contributors.
