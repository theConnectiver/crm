# ADR-002: SQLite through better-sqlite3, plain SQL migrations

- **Date**: 2026-11-29
- **Status**: proposed (until the owner accepts it)
- **Source**: `docs/PRD.md` section 6

## Context

The CRM serves one user and must store all of its data in a single file on the VPS volume. Upstream stores data in PostgreSQL through Supabase, which the project removes (PRD objective O3).

## Decision

Use `better-sqlite3` (synchronous API) with WAL enabled. Schema changes are numbered `.sql` files applied by a small migration runner. No ORM.

## Alternatives

- `node:sqlite`: still young, fewer features and less field use.
- Kysely: typed builder, but adds a layer for one small schema.
- Drizzle: same objection, plus its own migration format.

## Negative

- Native module: the Docker build stage needs build tools.
- SQL is written by hand and rows have no inferred types; zod row schemas compensate.
- A single file means a single writer process and backups must use the SQLite online backup, not a file copy.
