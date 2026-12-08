# ADR-l61fnd1-FND-1 — FTS5 index for global search

- **Date**: 2026-12-08
- **Ticket**: FND-1
- **Session**: l61fnd1

## Context

Global search used `LIKE '%word%'` over concatenated fields: a full scan per query and no accent folding ("Helene" missed "Hélène").

## Decision

One standalone FTS5 table `search_fts(name, content)` (tokenizer `unicode61 remove_diacritics 2`, prefix indexes), rowid = id * 8 + resource slot. Triggers on the six source tables keep it in sync; `rebuildSearchIndex()` refills it. Filters (archived, done) and result fields stay on the source tables at query time.

## Consequences

- Accent-insensitive; a word now matches as a token prefix, not anywhere inside a token.
- Every write to a searched table pays a small index write.
- Trigger SQL (migration 0041) and `ftsDocs.ts` hold the same expressions; a test compares both.
- Adding a searchable column means a new migration replacing that table's triggers.

## Alternatives considered

- External-content FTS tables per source: five-plus tables, still need triggers, joins to merge resources.
- Keep LIKE: no accent folding, linear scans.
