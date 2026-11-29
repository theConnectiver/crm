# MISSION: breakdown into domains, sections and parcels

Date: 2026-11-29. Source: `docs/PRD.md`. One parcel = one PR to `dev` = one test session.
Sizes: S about 0.5 agent-day, M about 1.5, L about 3.5 (with review and CI loop). Batches: parcels of one batch have no dependency on each other and can run in parallel; a batch starts when the previous ones are merged. Tags: `[SEC]` needs a security review (PRD section 8); `[OP]` is an operator parcel (owner action); `[COND]` is conditional on a decision or spike and excluded from the base estimate.

## Totals

| Batch | Parcels | Content |
|---|---|---|
| L0 | 7 | Provenance, telemetry cut, CI, ADRs, server skeleton, operator prerequisites |
| L1 | 6 | SQLite core, Stalwart spike and client, egress guard, Dockerfile, auth decision |
| L2 | 7 | Metadata engine, records API, views port, auth, contact mirror, compose, DNS/Dokploy |
| L3 | 12 | Metadata validation, attachments, OpenAPI contract, tokens, hardening, write-through, reconcile, new data provider and login UI, backup |
| L4 | 7 | Supabase removal, merge, contact UI, custom-field UI, pipelines, Sluice registration, OIDC (cond.) |
| L5 | 7 | Spreadsheet, hot-config UI, rebrand, demo removal, e2e, runbook, first production |
| Total | 46 | 17 S, 20 M, 9 L; 2 conditional; 7 operator |

Effort: about 70 agent-days (about 65 base), range 50 to 95; 4 to 6 weeks calendar with three parallel sessions.

## Domain 1. Foundation

### 1.1 Provenance, hygiene, CI
| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| F1.1 | Record provenance, keep MIT notice, review and prune upstream executable surface | `NOTICE`, `UPSTREAM.md`, `README.md`, `.claude/`, `.husky/`, `scripts/` | `UPSTREAM.md` cites the pinned commit and licence; `LICENSE.md` untouched; each of `.claude/hooks`, `.husky`, `scripts` is listed as kept or removed with a reason; test checks the files exist | none | L0 | S |
| F1.2 | Remove all telemetry and third-party calls (two Marmelab beacons, favicon.show, gravatar) | `src/components/admin/admin.tsx`, `src/components/atomic-crm/root/CRM.tsx`, `providers/commons/getFaviconUrl.ts`, `Avatar.tsx` | unit test: rendering `<CRM>` in production mode issues no request to a non-origin host; `grep -r "marmelab.com/.*telemetry\|favicon.show\|gravatar"` in `src/` is empty (tests aside); avatars fall back to initials | none | L0 | S |
| F1.3 | Replace workflows: check (lint, typecheck, unit, build, e2e), drop Pages/Supabase deploy and `claude.yml`; rewrite `harness.config.json` validation steps | `.github/workflows/`, `harness.config.json`, `.claude/rules/*.md` | A PR with a deliberate lint error is red, a clean PR is green; no workflow mentions supabase or gh-pages | none | L0 | M |
| F1.4 | Write ADR-001 to ADR-009 as files, status proposed | `adr/ADR-001..009-*.md` | Each file has context, decision, alternatives, negative consequences; a test fails if an ADR lacks a "Negative" section | none | L0 | S |

## Domain 2. Server (Node + SQLite)

### 2.1 Skeleton and storage
| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| S2.1 `[SEC]` | Create the `server/` workspace: Fastify, zod type provider, env config with validation, `/healthz`, structured logs with secret redaction, test harness | `server/package.json`, `server/src/app.ts`, `server/src/config.ts`, `server/test/` | `GET /healthz` returns 200 in a test; app refuses to start on a missing required env var; a log line never contains a value set as secret | none | L0 | M |
| S2.2 `[SEC]` | SQLite via `better-sqlite3`, WAL on, migration runner (numbered `.sql`), core schema ported from `supabase/schemas/01_tables.sql` without auth/RLS tables | `server/src/db/`, `server/migrations/0001_core.sql` | Test asserts `PRAGMA journal_mode` is `wal`; migrations apply twice idempotently; schema has `contact_refs`, `companies`, `deals`, `contact_notes`, `deal_notes`, `tasks`, `tags`, `sales` (single owner row) | S2.1 | L1 | L |

### 2.2 Metadata, API, views
| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| S2.3 | Metadata engine: tables `entity_defs`, `field_defs` (text, number, date, select, boolean), `pipeline_defs`, `stage_defs`, `view_defs`; CRUD routes; change takes effect without restart | `server/src/meta/`, `migrations/0002_meta.sql` | Test creates a field then reads the entity schema with it, same process, no restart; invalid field type rejected 422 | S2.2 | L2 | L |
| S2.4 `[SEC]` | Generic records API: list with filter (`field@op`, ra-core style), sort, pagination, `Content-Range`, create/read/update/delete, `custom_data` passthrough, audit log of mutations | `server/src/records/`, `migrations/0003_audit.sql` | Table-driven tests for each operator, sort, pagination; each mutation writes an audit row; SQL injection test via filter keys and values returns 400/empty, never executes | S2.2 | L2 | L |
| S2.5 | Validate `custom_data` against metadata on every write; generated columns for indexed fields on demand | `server/src/records/validateCustom.ts` | Writing a value of the wrong type for a defined field returns 422; unknown field key rejected | S2.3, S2.4 | L3 | S |
| S2.6 | Port views and search: `contacts_summary`, `companies_summary`, activity log, FTS5 global search with per-resource cap | `migrations/0004_views_fts.sql`, `server/src/search/` | Ported upstream cases (`08_search.sql` ranking, per-resource cap, name-match rank) pass as SQLite tests; summary counts match fixture | S2.2 | L2 | M |
| S2.7 `[SEC]` | Attachments on local disk: upload, download, delete with reference check (replaces `delete_note_attachments`) | `server/src/attachments/` | Upload then download returns same bytes; path traversal names rejected; a file shared by two notes survives deleting one | S2.4 | L3 | M |
| S2.8 | Contact merge (replaces `merge_contacts` function): merge CRM-owned data, then merge/delete in Stalwart per decision Q2 | `server/src/contacts/merge.ts` | Fixture: two contacts with notes, tasks, deals merge into one with all relations re-pointed, one Stalwart delete issued (mock) | S2.4, C4.3 | L4 | M |
| S2.9 | OpenAPI publication and contract test: `/openapi.json` (3.1), every route has request and response schemas | `server/src/openapi.ts`, `server/test/contract.test.ts` | Validator passes on the document; contract test fails when a route is registered without schema (verified by a failing fixture route) | S2.4 | L3 | S |

## Domain 3. Authentication

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| A3.1 `[SEC]` | Owner login: argon2id password, TOTP enrolment and check, session cookie (HttpOnly, SameSite=Strict), lockout after 5 failures, logout | `server/src/auth/`, `migrations/0005_auth.sql` | Tests: wrong password, wrong TOTP, replayed TOTP code rejected; sixth attempt inside the window locked; cookie flags asserted | S2.2 | L2 | M |
| A3.2 `[SEC]` | Scoped service tokens (read / write), hashed at rest, shown once, revocable, for Sluice | `server/src/auth/tokens.ts` | Read token cannot POST (403); revoked token fails (401); DB dump contains no token plaintext | A3.1 | L3 | M |
| A3.3 `[SEC]` | Hardening: rate limit, security headers and CSP with nonce per `web-security.md`, CSRF check on cookie-authenticated mutations | `server/src/security/` | Header assertions on every response class; cross-site POST without token rejected | A3.1 | L3 | S |
| A3.4 `[SEC][COND]` | Stalwart OAuth/OIDC login as alternative to A3.1 (only if Q1 answers OIDC) | `server/src/auth/oidc.ts` | Mock OIDC provider: valid token logs in; wrong issuer/audience rejected | A3.1, O7.2 | L4 | M |

## Domain 4. Stalwart contacts

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| C4.0 `[SEC]` | Spike: against the real Stalwart, read-only: session discovery, `Contact/get` on a few cards, document the capability and JSContact fields found; decision note | `docs/spike-stalwart-contacts.md` (no code kept) | Note states capability present/absent, sample field mapping, and the CardDAV decision; no write call made | O7.1 | L1 | S |
| C4.1 `[SEC]` | JMAP client library: session, `Contact/query`, `get`, `set`, `changes`, Bearer auth, timeouts, retry with backoff; fixture JMAP server for tests | `server/src/stalwart/client.ts`, `server/test/fixtures/jmap-server.ts` | Tests against the fixture: pagination, `changes` with `hasMoreChanges`, set error mapping, 401 and timeout handling; key never appears in logs | S2.1 | L1 | M |
| C4.2 `[SEC]` | Contact mirror: `contact_refs` full sync then incremental via `Contact/changes` state token, polling every 60 s, tombstones | `server/src/stalwart/sync.ts`, `migrations/0006_mirror.sql` | Fixture: initial import of 500 cards equals count; update and delete in fixture reflect after one tick; wiping the DB and re-syncing restores all contacts | C4.1, S2.2, C4.0 | L2 | L |
| C4.3 `[SEC]` | Write-through: create/update/delete contact in Stalwart first, then update mirror from response; CRM-only fields write locally | `server/src/contacts/writeThrough.ts` | Fixture: create returns Stalwart id stored in mirror; Stalwart error leaves the mirror untouched and returns a typed error | C4.2, S2.4 | L3 | M |
| C4.4 | Reconciliation and outage behavior: periodic full compare, drift report, sync status endpoint, CRM stays usable when Stalwart is down | `server/src/stalwart/reconcile.ts` | Test injects drift: report lists it and fix command repairs it; with fixture down, reads work and contact writes return 503 with retry hint | C4.2 | L3 | M |
| C4.5 `[SEC][COND]` | CardDAV fallback client (only if C4.0 finds no JMAP Contacts) | `server/src/stalwart/carddav.ts` | Same sync acceptance test as C4.2 against a CardDAV fixture | C4.0 | L3 | M |
| C4.6 `[SEC]` | Egress allowlist: outbound HTTP only to configured hosts; test records hosts | `server/src/net/egress.ts` | Request to any other host throws before connecting; test covers redirect to a foreign host | S2.1 | L1 | S |

## Domain 5. Frontend

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| U5.1 | HTTP data provider for `ra-core` against our API (replaces `providers/supabase/dataProvider.ts`): list/one/many/create/update/delete, filter mapping, custom methods | `src/components/atomic-crm/providers/http/` | Provider unit tests against the records API running on in-memory SQLite; upstream dataProvider tests ported and green | S2.4 | L3 | L |
| U5.2 `[SEC]` | Auth provider and login page (password + TOTP), session check, logout; no token in `localStorage` | `providers/http/authProvider.ts`, `login/LoginPage.tsx` | Component test: login flow, TOTP step, redirect on 401; storage inspection shows no credential | A3.1 | L3 | M |
| U5.3 | Remove Supabase: `ra-supabase-*`, `@supabase/supabase-js`, `supabase` CLI, `supabase/` dir, users admin, SSO, set-password, oauth-consent, invitations, scripts | `src/components/supabase/`, `src/components/atomic-crm/sales/`, `package.json`, `supabase/`, `scripts/` | `grep -ri supabase` clean (docs/ADR history excepted); typecheck, lint and unit tests green | U5.1, U5.2, S2.6, S2.7 | L4 | M |
| U5.4 | Contact UI on the mirror: Stalwart-owned fields shown with a sync badge, CRM-owned fields editable, edit goes through write-through | `contacts/ContactInputs.tsx`, `ContactShow.tsx`, `contactModel.ts` | Playwright: edit contact name, Stalwart fixture receives it; offline fixture shows error toast and no local change | U5.1, C4.3 | L4 | M |
| U5.5 | Metadata-driven fields: custom fields appear in forms, lists, show and filters from `field_defs` | `src/components/atomic-crm/meta/` | Playwright: add a field via API, reload, it appears in create form and list column, value persists; no rebuild | U5.1, S2.3, S2.5 | L4 | L |
| U5.6 | Configurable pipelines: deal stages and categories read from `pipeline_defs`; Kanban built from them | `deals/DealListContent.tsx`, `deals/dealUtils.ts`, `root/defaultConfiguration.ts` | Playwright: add a stage via API, Kanban shows a new column after refresh; cards move between stages and persist | U5.1, S2.3 | L4 | M |
| U5.7 | Spreadsheet view: editable grid, column chooser and order, sort, filter, saved views from `view_defs` | `src/components/atomic-crm/grid/` | Playwright: edit a cell inline, change persists; save a view, reload, view restored; 1,000-row fixture scrolls without error | U5.5 | L5 | L |
| U5.8 | Hot-config settings UI: edit fields, pipelines and views from the Settings page with live effect | `settings/` | Playwright: create a field and a stage from the UI and use both immediately, no restart | U5.5, U5.6 | L5 | L |
| U5.9 | Rebrand: name, logo (light/dark), title, favicon, PWA icons | `public/`, `index.html`, `root/logos/`, `CRM.tsx` | Test: no "Atomic CRM" string in the rendered app or `index.html` (license/provenance files excepted) | U5.3 | L5 | S |
| U5.10 | Drop demo mode and Pages deploy; keep FakeRest only for unit tests and stories | `vite.demo.config.ts`, `demo/`, `scripts/ghpages-deploy.mjs`, `package.json` | `npm run build` passes; no `dev:demo`/`build:demo` script; FakeRest tests still green | U5.3 | L5 | S |
| U5.11 | Port or rewrite the 7 e2e specs against the real server; add egress-recording check (O8) | `e2e/`, `playwright.config.ts` | All specs green in CI on the Docker image; egress test fails when a foreign host is called (verified once with a deliberate call) | U5.4, U5.5, U5.6, U5.7 | L5 | L |

## Domain 6. Deployment

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| D6.1 `[SEC]` | Multi-stage Dockerfile: build web and server, run as non-root, healthcheck, data volume path | `Dockerfile`, `.dockerignore` | `docker build` succeeds in CI; container runs as non-root (checked); `/healthz` 200 | S2.1 | L1 | M |
| D6.2 | `compose.yml`: service, volume, env, Traefik labels (Host rule, TLS, headers), Dokploy-ready | `compose.yml`, `docs/OPERATIONS.md` (stub) | `docker compose config` valid; CI starts the stack and curls `/healthz` | D6.1 | L2 | S |
| D6.3 `[SEC]` | Backup: online SQLite backup command (`VACUUM INTO` or backup API) on a schedule, retention, restore command and rehearsal test | `server/src/ops/backup.ts` | Test: back up under write load, restore into a new file, row counts equal and integrity check `ok` | S2.2, D6.1 | L3 | M |
| D6.4 | Runbook and post-deploy smoke script | `docs/OPERATIONS.md`, `scripts/smoke.ts` | Smoke script passes against the CI stack: login, create record, read via token, `/openapi.json` valid | D6.2, D6.3 | L5 | S |

## Domain 7. Operator parcels (owner action)

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| O7.1 `[OP][SEC]` | Create a Stalwart API key with the least rights needed for contacts on account `g`; hand it to the session through Dokploy/Sluice secret store, never in chat or repo | none | Owner confirms the key exists, its scope, and where it is stored | none | L0 | S |
| O7.2 `[OP]` | Decide login mode (Q1) | `adr/ADR-006` status | ADR-006 marked accepted with the chosen option | F1.4 | L1 | S |
| O7.3 `[OP]` | DNS name, Traefik host, Dokploy application from GitHub branch `dev` with compose, environment variables | none | Owner confirms the URL resolves with valid TLS to a placeholder or `/healthz` | D6.1 | L2 | M |
| O7.4 `[OP]` | Branch protection on `dev` and `main`; configure the Haiku test session per PR | repo settings | Owner confirms a PR cannot merge without green checks | none | L0 | S |
| O7.5 `[OP]` | Choose and prepare the backup destination (snapshot or remote copy) | none | Owner confirms destination and access; D6.3 copy lands there once | D6.3 | L3 | S |
| O7.6 `[OP]` | First production deploy approval, backup first, then validate 20 sampled contacts against Stalwart | none | Owner signs off the 20-contact check and the restore rehearsal | D6.4, U5.11 | L5 | M |
| O7.7 `[OP]` | Register the OpenAPI document and a scoped token in Sluice; run one read and one write call | none | Owner confirms Sluice lists the tools and a write shows in the audit log | S2.9, A3.2, O7.3 | L4 | S |

## Order of attack
1. L0 and L1 remove the main unknown first: the Stalwart spike (C4.0) and the client (C4.1) run before any UI work.
2. If C4.0 shows no JMAP Contacts, activate C4.5 and re-estimate (about +1.5 agent-days).
3. Deliver pipelines (U5.6) before the spreadsheet (U5.7): if R3 bites, a Kanban with configurable stages is already a usable CRM.
