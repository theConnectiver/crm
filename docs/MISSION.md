# MISSION: breakdown into domains, sections and parcels

Date: 2026-11-29. Source: `docs/PRD.md`. One parcel = one PR to `dev` = one test session. 25 parcels. **Amended 2026-11-29: see the last section, "Amendment 2026-11-29" (new parcels L7 to L15, obsolete parcels marked SUPERSEDED).**
Sizes: S about 0.5 agent-day, M about 1.5, L about 3.5 (with review and CI loop). Batches: parcels of one batch have no dependency on each other and can run in parallel; a batch starts when the previous ones are merged. Tags: `[SEC]` needs a security review (PRD section 8); `[OP]` is an operator parcel (owner action). A parcel that outgrows size L is split, keeping its acceptance tests.
Parcel ids: F foundation, S server, A auth, C Stalwart contacts, U frontend, D deployment, OP operator (OP is used to avoid a clash with the PRD objectives O1 to O12).

## Totals

| Batch | Parcels | Content |
|---|---|---|
| L0 | F1, F2, S1, OP1 | Provenance and ADRs, CI, server skeleton with SQLite and egress guard, Stalwart service token |
| L1 | S3, S4, A1, C1, D1 | Records API and OpenAPI, views and search, OIDC login, JMAP client, Docker and compose |
| L2 | S2, S5, A2, C2, U1, D2 | Metadata engine, attachments, API tokens and hardening, mirror and reconcile, HTTP provider and login UI, backup |
| L3 | C3, U2, U4, U5, OP2 | Write-through, Supabase removal and rebrand, custom fields and settings UI, pipelines, DNS/Dokploy/OIDC client |
| L4 | S6, U3, U6 | Merge, contact UI, spreadsheet |
| L5 | U7 | End-to-end specs and egress check |
| L6 | OP3 | First production deploy and Sluice registration |
| Total | 25 | 1 S, 16 M, 8 L; 3 operator; 0 conditional |

Effort: 22 agent parcels (14 M, 8 L) about 49 agent-days, range 38 to 65; operator parcels about 3 to 4 hours of owner time. Critical path 7 batches, about 22 agent-days; 5 to 7 weeks calendar with three parallel sessions. Previous draft: 46 parcels, about 70 days.

## Domain 1. Foundation

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| F1 | Record provenance, keep MIT notice, review and prune upstream executable surface, remove all telemetry and third-party calls (two Marmelab beacons, favicon.show, gravatar), write four ADR files (002 SQLite, 003 records API, 004 mirror and write-through, 006 OIDC login) | `NOTICE`, `UPSTREAM.md`, `README.md`, `.claude/`, `.husky/`, `scripts/`, `src/components/admin/admin.tsx`, `src/components/atomic-crm/root/CRM.tsx`, `providers/commons/getFaviconUrl.ts`, `Avatar.tsx`, `adr/ADR-002`, `ADR-003`, `ADR-004`, `ADR-006` | `UPSTREAM.md` cites the pinned commit and licence; `LICENSE.md` untouched; each of `.claude/hooks`, `.husky`, `scripts` is listed as kept or removed with a reason; unit test: rendering `<CRM>` in production mode issues no request to a non-origin host; `grep -r "marmelab.com/.*telemetry\|favicon.show\|gravatar"` in `src/` is empty (tests aside); avatars fall back to initials; each ADR file has context, decision, alternatives and a "Negative" section (test fails otherwise); ADR-006 states that login depends on Stalwart availability | none | L0 | M |
| F2 | Replace workflows: check (lint, typecheck, unit, build, e2e), drop Pages/Supabase deploy and `claude.yml`; rewrite `harness.config.json` validation steps and the Supabase-specific harness rules | `.github/workflows/`, `harness.config.json`, `.claude/rules/*.md` | A PR with a deliberate lint error is red, a clean PR is green; no workflow mentions supabase or gh-pages | none | L0 | M |

## Domain 2. Server (Node + SQLite)

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| S1 `[SEC]` | Create the `server/` workspace: Fastify, zod type provider, env config with validation, `/healthz`, minimal swagger registration, structured logs with secret redaction, test harness. SQLite via `better-sqlite3`, WAL on, migration runner (numbered `.sql`), core schema ported from `supabase/schemas/01_tables.sql` without auth/RLS tables. Egress allowlist: outbound HTTP only to configured hosts | `server/package.json`, `server/src/app.ts`, `server/src/config.ts`, `server/src/db/`, `server/src/net/egress.ts`, `server/migrations/0001_core.sql`, `server/test/` | `GET /healthz` returns 200; app refuses to start on a missing required env var; a log line never contains a value set as secret; `PRAGMA journal_mode` is `wal`; migrations apply twice idempotently; schema has `contact_refs`, `companies`, `deals`, `contact_notes`, `deal_notes`, `tasks`, `tags`, `sales` (single owner row); a request to a non-allowed host throws before connecting, including a redirect to a foreign host | none | L0 | L |
| S2 | Metadata engine: tables `entity_defs`, `field_defs` (text, number, date, select, boolean), `pipeline_defs`, `stage_defs`, `view_defs`; CRUD routes; change takes effect without restart. Validate `custom_data` against metadata on every record write | `server/src/meta/`, `server/src/records/validateCustom.ts`, `migrations/0007_meta.sql` | Test creates a field then reads the entity schema with it, same process, no restart; invalid field type rejected 422; writing a value of the wrong type for a defined field returns 422; unknown field key rejected | S1, S3 | L2 | L |
| S3 `[SEC]` | Generic records API: list with filter (`field@op`, ra-core style), sort, pagination, `Content-Range`, create/read/update/delete, `custom_data` passthrough, audit log of mutations (also used for contact deletion). OpenAPI publication: `/openapi.json` (3.1) with a contract test | `server/src/records/`, `server/src/openapi.ts`, `server/test/contract.test.ts`, `migrations/0002_audit.sql` | Table-driven tests for each operator, sort, pagination; each mutation writes an audit row; SQL injection test via filter keys and values returns 400/empty, never executes; OpenAPI validator passes; contract test fails when a route is registered without schema (verified by a failing fixture route) | S1 | L1 | L |
| S4 | Port views and search: `contacts_summary`, `companies_summary`, activity log, global search with `LIKE` and a per-resource cap (FTS5 deferred) | `migrations/0004_views.sql`, `server/src/search/` | Ported upstream cases (`08_search.sql` per-resource cap, name-match rank) pass as SQLite tests with `LIKE`; summary counts match fixture | S1 | L1 | M |
| S5 `[SEC]` | Attachments on local disk: upload, download, delete with reference check (replaces `delete_note_attachments`) | `server/src/attachments/` | Upload then download returns same bytes; path traversal names rejected; a file shared by two notes survives deleting one | S3 | L2 | M |
| S6 | Contact merge (replaces `merge_contacts` function): re-point CRM-owned data (notes, tasks, deals) to the surviving contact, update the survivor in Stalwart, delete the other contact in Stalwart through the audited delete of C3 | `server/src/contacts/merge.ts` | Fixture: two contacts with notes, tasks, deals merge into one with all relations re-pointed, one audit entry and one Stalwart delete issued (mock) | S3, C3 | L4 | M |

## Domain 3. Authentication

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| A1 `[SEC]` **SUPERSEDED 2026-11-29 (R1, R2)** | Owner login delegated to Stalwart through OIDC: authorization code flow with PKCE, state and nonce, ID token validation (issuer, audience, expiry), check that the identity is the admin account (accountId `g`, admin@cosmohpi.com), then session cookie (HttpOnly, SameSite=Strict, idle timeout), logout. Nothing local: no password, no TOTP, no lockout | `server/src/auth/oidc.ts`, `server/src/auth/session.ts`, `migrations/0005_sessions.sql` | Mock OIDC provider tests: valid admin identity logs in; another identity rejected 403; wrong issuer, wrong audience, bad nonce, replayed state rejected; cookie flags asserted; provider down returns a clear 503 and no session | S1 | L1 | M |
| A2 `[SEC]` | Sluice API tokens (read / write scopes), hashed at rest, shown once, revocable, distinct from OIDC login and from the Stalwart service token. Hardening: rate limit, security headers and CSP with nonce per `web-security.md`, CSRF check on cookie-authenticated mutations | `server/src/auth/tokens.ts`, `server/src/security/`, `migrations/0006_tokens.sql` | Read token cannot POST (403); revoked token fails (401); DB dump contains no token plaintext; an OIDC session cookie is not accepted as a bearer token and an API token cannot open a UI session; the Stalwart service token is rejected as a bearer; header assertions on every response class; cross-site POST without token rejected | A1, S3 | L2 | M |

## Domain 4. Stalwart contacts

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| C1 `[SEC]` | JMAP Contacts client library on Stalwart 1.2.1 (`ContactCard`, `AddressBook`, `urn:ietf:params:jmap:contacts`): session, `ContactCard/query`, `get`, `set`, `changes`, Bearer service token, timeouts, retry with backoff; fixture JMAP server for tests. JSContact mapping note kept: JSContact fields to mirror columns, unmapped fields preserved | `server/src/stalwart/client.ts`, `server/src/stalwart/mapping.ts`, `docs/stalwart-jscontact-mapping.md`, `server/test/fixtures/jmap-server.ts` | Tests against the fixture: pagination, `changes` with `hasMoreChanges`, set error mapping, 401 and timeout handling, JSContact round trip loses no mapped field; token never appears in logs; read-only live run by the owner with the OP1 token lists the capability and reads a few cards (no write call) | S1, OP1 | L1 | M |
| C2 `[SEC]` | Contact mirror: `contact_refs` full sync then incremental via `ContactCard/changes` state token, polling every 60 s, tombstones. Reconciliation and outage behavior: periodic full compare, drift report, sync status endpoint, CRM stays usable when Stalwart is down | `server/src/stalwart/sync.ts`, `server/src/stalwart/reconcile.ts`, `migrations/0008_mirror.sql` | Fixture: initial import of 500 cards equals count; update and delete in fixture reflect after one tick; wiping the DB and re-syncing restores all contacts; injected drift is listed by the report and repaired by the fix command; with fixture down, reads work and contact writes return 503 with retry hint | C1, S1 | L2 | L |
| C3 `[SEC]` | Write-through: create/update in Stalwart first, then update mirror from response; CRM-only fields write locally. Delete: write an audit entry (contact id plus snapshot) first, then call the Stalwart destroy, then drop the mirror row | `server/src/contacts/writeThrough.ts` | Fixture: create returns Stalwart id stored in mirror; Stalwart error leaves the mirror untouched and returns a typed error; delete writes the audit entry before the destroy call (call order asserted); a failing audit write means no destroy call is issued | C2, S3 | L3 | M |

## Domain 5. Frontend

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| U1 `[SEC]` **login part SUPERSEDED 2026-11-29 (R2)** | HTTP data provider for `ra-core` against our API (replaces `providers/supabase/dataProvider.ts`): list/one/many/create/update/delete, filter mapping, custom methods. Auth provider and login page for the OIDC flow (redirect to Stalwart, session check, logout); no credential in `localStorage` | `src/components/atomic-crm/providers/http/`, `providers/http/authProvider.ts`, `login/LoginPage.tsx` | Provider unit tests against the records API running on in-memory SQLite; upstream dataProvider tests ported and green; component test: login redirects to the OIDC provider, 401 sends back to login, logout clears the session; storage inspection shows no credential | S3, A1 | L2 | L |
| U2 | Remove Supabase: `ra-supabase-*`, `@supabase/supabase-js`, `supabase` CLI, `supabase/` dir, users admin, SSO, set-password, oauth-consent, invitations. Drop demo mode and Pages deploy (FakeRest kept for unit tests and stories). Rebrand: name, logo (light/dark), title, favicon, PWA icons | `src/components/supabase/`, `src/components/atomic-crm/sales/`, `package.json`, `supabase/`, `scripts/`, `vite.demo.config.ts`, `demo/`, `public/`, `index.html`, `root/logos/`, `CRM.tsx` | `grep -ri supabase` clean (docs/ADR history excepted); typecheck, lint and unit tests green; `npm run build` passes; no `dev:demo`/`build:demo` script; FakeRest tests still green; no "Atomic CRM" string in the rendered app or `index.html` (license/provenance files excepted) | U1, S4, S5 | L3 | M |
| U3 | Contact UI on the mirror: Stalwart-owned fields shown with a sync badge, CRM-owned fields editable, edit goes through write-through, delete shows the audited-delete behavior | `contacts/ContactInputs.tsx`, `ContactShow.tsx`, `contactModel.ts` | Playwright: edit contact name, Stalwart fixture receives it; offline fixture shows error toast and no local change; deleting a contact removes it from the fixture and leaves an audit entry | U1, C3 | L4 | M |
| U4 | Metadata-driven fields: custom fields appear in forms, lists, show and filters from `field_defs`; Settings page editors for fields and saved views with live effect | `src/components/atomic-crm/meta/`, `settings/` | Playwright: add a field via API, reload, it appears in create form and list column, value persists; create a field and a view from the Settings UI and use both immediately; no rebuild, no restart | U1, S2 | L3 | L |
| U5 | Configurable pipelines: deal stages and categories read from `pipeline_defs`; Kanban built from them; Settings editor for stages | `deals/DealListContent.tsx`, `deals/dealUtils.ts`, `root/defaultConfiguration.ts`, `settings/` | Playwright: add a stage via API and via Settings, Kanban shows a new column after refresh; cards move between stages and persist | U1, S2 | L3 | M |
| U6 | Spreadsheet view: editable grid, column chooser and order, sort, filter, saved views from `view_defs` | `src/components/atomic-crm/grid/` | Playwright: edit a cell inline, change persists; save a view, reload, view restored; 1,000-row fixture scrolls without error | U4 | L4 | L |
| U7 | Port or rewrite the 7 e2e specs against the real server; add egress-recording check (O8); extend `scripts/smoke.ts` with token read and write | `e2e/`, `playwright.config.ts`, `scripts/smoke.ts` | All specs green in CI on the Docker image; egress test fails when a foreign host is called (verified once with a deliberate call); smoke script passes against the CI stack: create record, read via token, `/openapi.json` valid | U2, U3, U4, U5, U6, S6, D1 | L5 | L |

## Domain 6. Deployment

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| D1 `[SEC]` | Multi-stage Dockerfile (build web and server, non-root, healthcheck, data volume path); compose.yml publishing 127.0.0.1 only, Traefik route via file provider documented in docs/OPERATIONS.md, Dokploy-ready; runbook stub and first smoke script (healthz, `/openapi.json`) | `Dockerfile`, `.dockerignore`, `compose.yml`, `docs/OPERATIONS.md`, `scripts/smoke.ts` | `docker build` succeeds in CI; container runs as non-root (checked); `docker compose config` valid; CI starts the stack and the smoke script passes | S1 | L1 | M |
| D2 `[SEC]` | Backup: online SQLite backup command (`VACUUM INTO` or backup API) on a schedule, retention, restore command and rehearsal test; runbook section | `server/src/ops/backup.ts`, `docs/OPERATIONS.md` | Test: back up under write load, restore into a new file, row counts equal and integrity check `ok` | S1, D1 | L2 | M |

## Domain 7. Operator parcels (owner action)

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| OP1 `[OP][SEC]` **service token SUPERSEDED 2026-11-29 (OP4)** | Create the Stalwart service API token (sync only, least rights for contacts on account `g`) and hand it to the session through Dokploy/Sluice secret store, never in chat or repo. Branch protection on `dev` and `main`; configure the Haiku test session per PR | repo settings | Owner confirms the token exists, its scope, and where it is stored; owner confirms a PR cannot merge without green checks | none | L0 | S |
| OP2 `[OP]` **OIDC client part SUPERSEDED 2026-11-29 (OP5)** | DNS name, Traefik host, Dokploy application from GitHub branch `dev` with compose, environment variables; register the OIDC client for the CRM in Stalwart (redirect URI on the new host); choose and prepare the backup destination | none | Owner confirms the URL resolves with valid TLS to `/healthz`; the OIDC client exists with the right redirect URI and its secret is only in Dokploy; backup destination and access confirmed, and the D2 copy lands there once | D1, D2 | L3 | M |
| OP3 `[OP]` | First production deploy approval, backup first, then validate 20 sampled contacts against Stalwart; check a live OIDC login as the admin account; register the OpenAPI document and a scoped Sluice API token in Sluice, run one read and one write call | none | Owner signs off the 20-contact check, the live login and the restore rehearsal; Sluice lists the tools and a write shows in the audit log | OP2, A2, S3, U7 | L6 | M |

## Order of attack
1. L0 and L1 settle the foundation, the server core, the OIDC login and the JMAP client; the Stalwart contract is already verified, so no spike is needed.
2. Deliver pipelines (U5) before the spreadsheet (U6): if R2 bites, a Kanban with configurable stages is already a usable CRM.
3. The critical path runs S1, S3, S2, U4, U6, U7, OP3; keep these on dedicated sessions and put the M parcels around them.

## Amendment 2026-11-29

Source: `docs/PRD.md` section 12. Atomail is merged into the CRM (five modules), several Stalwart accounts, own login with internal check, ownership, shared address book, appointments through JMAP Calendars, phones through DAV. Existing parcels S1-S5, A1-A2, C1-C2, D1-D2 and U1 are delivered; the amendment continues the batch numbering at L7. Sizes, tags and batch rules are as above. Reuse from Atomail (theConnectiver/Atomail, commit `daaffef12b44e051f9f586d469d08f7f6ebcc590`): by rewrite, provenance recorded in `docs/provenance.md` (created by K1).
New domain ids: V spikes, K Stalwart client, R login and users, P ownership, AD Administration, ML Mail, CA Calendar, CT Contacts, AP app passwords, plus F3, A3, C4, C5, U8 and operator parcels OP4 to OP8. Every module parcel also ships its OpenAPI route (O20).

### Obsolete (marked SUPERSEDED above)

| Parcel | What becomes obsolete | Replaced by |
|---|---|---|
| A1 | Public OIDC login, admin identity check | R1, R2 (R2 removes the OIDC code, variables and tests) |
| U1 (login part only) | OIDC login page and redirect | R2 (the data provider part stays) |
| OP2 (OIDC client part only) | OIDC client at Stalwart, `OIDC_*` variables | OP5 (deletes the client and the variables); DNS, Traefik host, Dokploy parts stay valid |
| OP1 | Contacts-only service token for account `g` | OP4 (administration key); the old token is revoked in OP5 |
| ADR-006 | Public OIDC decision | ADR-010 |

### Totals

| Batch | Parcels | Content |
|---|---|---|
| L7 | F3, K1, OP4 | ADR and docs, port of the Stalwart client, admin key and test accounts |
| L8 | V1, V2 | Spikes: internal credential check; cross-account access, DAV under the CRM host, JMAP Calendars invitations |
| L9 | R1, C4, (R3) | Login server and users and roles, shared address book, conditional TOTP in the CRM |
| L10 | R2, A3, P1, C5 | Login page and OIDC removal, authorization guard, ownership model, mirror migration |
| L11 | AD1, P2, ML1, CA1, CT1, AP1, OP5 | Administration shell and domains, owner UI, mail client, calendar client, Contacts module, app passwords server, closing Stalwart web paths |
| L12 | AD2, AD3, AD4, AD5, ML2, CA2, CT2, AP2, OP6 | DKIM, accounts, aliases, queues and logs, mail folders and list, calendar month and list, books and vCard, devices page, DAV routes |
| L13 | AD6, ML3, ML4, ML5, ML8, ML9, CA3, CA4, CA6, OP7 | Reports and dashboard, reader, actions, compose, mailbox switcher, folder management, week and day, appointments, ICS feed, create the two accounts |
| L14 | ML6, ML7, CA5, CT3, (AD7) | Attachments, reply and forward, attendee status, recipient autocomplete, deferred admin screens |
| L15 | U8, OP8 | Multi-user e2e, production recette |
| Total | 43 counted (+2) | Agent: 38 (10 S, 27 M, 1 L). Operator: 5 (4 S, 1 M). Outside the count: R3 (conditional M), AD7 (deferred M) |

Effort: about 49 agent-days (38 parcels), about 52 with R3 and AD7; range 38 to 75. Operator about 5 to 7 hours. Critical path L7 to L15 about 15 to 16 agent-days; 6 to 9 weeks calendar with three parallel sessions. The spikes (V1, V2) can reorder L9 to L11 if they force a fallback; plan one buffer batch.

### Domain 8. Spikes and foundation

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| F3 | Land ADR-010 (done in the amendment PR), write ADR-011 to ADR-014 as files, update `docs/OPERATIONS.md` for the new network and credentials, create `docs/provenance.md` | `adr/ADR-011..014`, `docs/OPERATIONS.md`, `docs/provenance.md` | Each ADR has context, decision, alternatives and Negative (test); provenance lists Atomail commit, licence status and "nothing copied yet" | none | L7 | S |
| V1 `[SEC]` | Spike: verify credentials inside the server network with TOTP. Try JMAP Basic auth on the internal URL (password plus TOTP code form), then an internal authentication endpoint; report which works, with the requests; if none verifies a TOTP account, recommend R3 | `docs/spikes/V1-internal-auth.md`, `scripts/spike-v1.ts` | Report lists, for a password-only account and a TOTP account, the request, the response, the result (works or not); the script runs with test accounts only and prints no credential; ADR-010 point 7 is updated with the chosen method | OP4 | L8 | M |
| V2 `[SEC]` | Spike: (a) server-side access to another account's mailbox, calendar and contacts with the administration key (target account id, or sharing rights); (b) a JMAP Calendars event with an internal and an external participant: delivery of iTIP; (c) CalDAV/CardDAV served under `crm.cosmohpi.com` through a path-limited Traefik route: link host names, `.well-known` redirects, app password login; (d) shared address book visible to a second account | `docs/spikes/V2-access-calendars-dav.md`, `scripts/spike-v2.ts` | Report answers (a) to (d) with requests and results, each "proven" or "not proven"; names the access method retained for ADR-010 point 8 and the fallback if (b) or (c) fail; test accounts only | OP4, K1 | L8 | M |

## Domain 9. Stalwart administration client

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| K1 `[SEC]` | Port the typed Stalwart client from Atomail (JMAP core, `x:*` administration objects, generated types from the schema JSON of Stalwart 1.2.1, error envelope) into `server/src/stalwart/admin/`; reuse the C1 transport; internal base URL and administration key from configuration; add the JMAP Mail, Calendars and Sharing capability constants | `server/src/stalwart/admin/**`, `server/src/stalwart/admin/generated/`, `scripts/gen-stalwart.ts`, `server/test/fixtures/` | Generation is reproducible (rerun gives no diff); tests against the fixture server for `Domain`, `Account`, `QueuedMessage`; key never in logs (test); client refuses a public hostname unless allowed in configuration | S1, C1 | L7 | M |

## Domain 10. Login, users, authorization

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| R1 `[SEC]` | Server login: verify email, password and TOTP through the method chosen in V1, create a session per user, `users` table (Stalwart account id, email, role super-admin or user), session reuse from A1 (cookie flags, idle timeout), logout, rate limit per account and per address | `server/src/auth/login.ts`, `server/src/auth/session.ts`, `server/src/auth/users.ts`, `migrations/0009_users.sql` | Fixture Stalwart: valid user logs in; wrong password 401; TOTP missing or wrong 401; unknown account 401 (no creation); super-admin role comes from configuration (`SUPER_ADMIN_EMAIL`); cookie flags asserted; rate limit blocks the 11th attempt; Stalwart down returns 503 and no session | V1, K1, A1 | L9 | M |
| R3 `[SEC]` conditional | Only if V1 shows Stalwart cannot verify TOTP accounts: TOTP managed by the CRM (secret encrypted with an environment key, enrolment page, verification) | `server/src/auth/totp.ts`, `migrations/0010_totp.sql` | Enrolment then login with a code succeeds; replayed code rejected; DB dump holds no TOTP secret in clear (test) | R1 | L9 | M |
| R2 `[SEC]` | Login page of the CRM (email, password, TOTP field shown when needed), session check, logout; remove the OIDC login: code, tests, `OIDC_*` variables, docs | `src/components/atomic-crm/login/LoginPage.tsx`, `providers/http/authProvider.ts`, `server/src/auth/oidc.ts` (deleted), `docs/OPERATIONS.md` | Component test: login succeeds, error shows on 401, TOTP field appears on demand; `grep -ri oidc` over `src/` and `server/` is empty (history and ADR excepted); no credential in `localStorage` | R1 | L10 | M |
| A3 `[SEC]` | One authorization guard for all routes: roles, ownership of mailbox, calendar and contact access; super-admin sees all; user sees own; `/api/admin/*` super-admin only; the guard is the only place that decides | `server/src/auth/guard.ts`, `server/src/auth/policy.ts`, `server/test/authz-matrix.test.ts` | Matrix test: user A against user B on mail, calendar, contact routes (403); user against admin routes (403); super-admin reaches all (200); a route registered without a guard policy fails the contract test | R1, K1 | L10 | M |

## Domain 11. Ownership

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| P1 | Data model: `organizations` table; `owner_id` and `organization_id` on contacts (refs), companies, deals, prospects; migration assigns existing rows to the super-admin; API filters on owner and organization; default listing shows everything | `migrations/0011_ownership.sql`, `server/src/records/`, `server/src/meta/` | Migration test: every existing row gets the super-admin as owner; filter by owner returns only that owner's rows; default list returns all; creating a contact without organization is flagged as draft | R1, S3 | L10 | M |
| P2 | UI: owner and organization columns, owner and organization filters, owner picker in forms, organization on the contact form | `src/components/atomic-crm/contacts/`, `companies/`, `deals/`, `filters/` | Playwright: owner shown in lists, filter by owner works, new record defaults owner to the current user | P1, R2 | L11 | S |

## Domain 12. Shared address book and Contacts module

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| C4 `[SEC]` | Provision the shared address book in Stalwart and a helper that shares it with an account (read and write) through JMAP Sharing; used when an account is created | `server/src/stalwart/sharedBook.ts` | Fixture: book created once (idempotent); sharing helper grants the account; a second account lists the same cards; method matches the V2 result | K1, V2 | L9 | M |
| C5 `[SEC]` | Migrate the C2 mirror to the shared book: copy cards from the account `g` book into the shared book, rewire `contact_refs` (`stalwart_id`, address book id), dedupe, keep CRM-only data; audit entry first; switch C2 sync and C3 write-through to the shared book | `server/src/stalwart/migrateBook.ts`, `server/src/stalwart/sync.ts`, `server/src/contacts/writeThrough.ts`, `migrations/0012_book.sql` | Fixture with 500 cards: counts equal before and after, every `contact_refs` row keeps its notes, tasks and deals, no card twice, rerun is a no-op; after the switch an edit reaches the shared book and the mirror | C4, C2, C3 | L10 | M |
| CT1 | Contacts module: list, search, card view and edit on the same data as the CRM contact screens (same API), organization shown, link to the CRM record | `src/components/atomic-crm/contactsModule/**`, `server/src/contacts/routes.ts` | Playwright: a card edited in the module shows in the CRM contact within one refresh; search finds by name and email; OpenAPI route present | C5, A3, R2 | L11 | M |
| CT2 | Books, groups and vCard import and export in the Contacts module | `src/components/atomic-crm/contactsModule/books/**` | Import of 500 vCards yields 500 contacts; export then import is lossless on mapped fields | CT1 | L12 | M |
| CT3 | Recipient autocomplete in the Mail composer from the shared book | `src/components/atomic-crm/mail/compose/recipients.tsx` | Typing three letters proposes matching contacts; selecting adds the address | CT1, ML5 | L14 | S |

## Domain 13. Administration module (super-admin)

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| AD1 `[SEC]` | Module shell (navigation visible to the super-admin only, server guard), domains: list, create, edit, delete; route and screen | `src/components/atomic-crm/admin/**`, `server/src/admin/domains.ts` | Non-super-admin gets 403 and no menu entry; domain created appears in the fixture; delete writes an audit entry first | A3, K1, R2 | L11 | M |
| AD2 `[SEC]` | DKIM: generate, show the DNS record, delete | `admin/dkim/**`, `server/src/admin/dkim.ts` | Key generated in fixture; DNS record text matches expected; non-super-admin 403 | AD1 | L12 | S |
| AD3 `[SEC]` | Accounts: list, create (quota, password, role), edit, disable, delete (audited); on creation create the CRM `users` row, share the address book (C4) and grant the access chosen in V2 | `admin/accounts/**`, `server/src/admin/accounts.ts` | Fixture: account created, `users` row exists, shared book visible to it; created user can log in (R1); delete writes the snapshot before the destroy call (order asserted); no creation route outside Administration | AD1, R1, C4 | L12 | M |
| AD4 `[SEC]` | Aliases, groups, mailing lists | `admin/aliases/**`, `server/src/admin/aliases.ts` | Fixture round trip for each object; 403 for users | AD1 | L12 | M |
| AD5 `[SEC]` | Outgoing queue (list, retry, delete, detail) and server logs with filter | `admin/queue/**`, `admin/logs/**` | Queue message listed and retried in fixture; log filter returns matching lines; 403 for users | AD1 | L12 | M |
| AD6 `[SEC]` | DMARC and TLS-RPT reports, limited dashboard (version, accounts, queue, disk; Community data only) | `admin/reports/**`, `admin/dashboard/**` | Reports list and detail render from fixture; dashboard shows only available fields | AD1 | L13 | M |
| AD7 `[SEC]` deferred | Antispam settings, system settings (listeners, TLS, limits), backups status page | `admin/spam/**`, `admin/server-settings/**`, `admin/backups/**` | Fixture round trip per screen; 403 for users | AD1 | L14 | M |

## Domain 14. Mail module

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| ML1 `[SEC]` | Server mail client over JMAP Mail: mailboxes, `Email/query`, `get`, `set`, blobs, with the per-user access method proven in V2; routes with the A3 guard | `server/src/mail/jmap/**`, `server/src/mail/routes/mailboxes.ts` | Fixture: user lists own folders; user A asking for B's folders gets 403; super-admin lists B's folders (200); OpenAPI routes present | A3, V2, K1 | L11 | M |
| ML2 | Mail module shell, folder tree with counters, message list (pagination, sort) | `src/components/atomic-crm/mail/folders/**`, `mail/list/**`, `server/src/mail/routes/messages.ts` | Playwright: folders show counters; list of 200 fixture messages pages without error | ML1, R2 | L12 | M |
| ML3 `[SEC]` | Safe reading: sanitized HTML, no remote images by default, attachments downloaded as streams, thread | `mail/reader/**`, `server/src/mail/render/**` | Test set of hostile messages (script, tracking pixel, trap links) renders without script and without remote request; attachment downloads equal bytes | ML2 | L13 | M |
| ML4 | Actions: read and unread, flag, move, archive, delete, multi-select; full-text search | `mail/actions/**`, `mail/search/**` | Playwright: each action persists after refresh in the fixture; search returns matches | ML2 | L13 | M |
| ML5 `[SEC]` | Compose and send: rich-text composer, recipients, drafts, send through `EmailSubmission`, copy in Sent | `mail/compose/**`, `server/src/mail/submit/**` | Playwright: message sent is received by a fixture mailbox and stored in Sent; draft survives reload; user cannot send as another address | ML2 | L13 | M |
| ML6 `[SEC]` | Attachments: upload by blob, server size limit, preview | `mail/compose/attachments/**` | Attachment of 5 MB sent and received intact; size above the limit rejected with a clear message | ML5 | L14 | M |
| ML7 | Reply, reply all, forward; identities and signatures | `mail/compose/reply/**`, `mail/identities/**` | Reply fills recipient, subject prefix and quote; signature added once | ML5 | L14 | S |
| ML8 `[SEC]` | Mailbox switcher for the super-admin (all accounts); invisible for users | `mail/mailbox-switch/**` | Super-admin switches to another account and lists its folders; a user sees no switcher and the route answers 403 | ML2, A3 | L13 | S |
| ML9 | Folder management: create, rename, delete, subscribe | `mail/folder-admin/**` | Each operation round-trips on the fixture; delete of a non-empty folder is refused by Stalwart and shown as an error | ML2 | L13 | S |

## Domain 15. Calendar module

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| CA1 `[SEC]` | Server calendar client over JMAP Calendars: calendars, `CalendarEvent` query, get, set, with the V2 access method; routes with the A3 guard; CalDAV wrapper only if V2 says JMAP fails | `server/src/calendar/**` | Fixture: create, read, update, delete an event; user A cannot read B's calendar; super-admin can; OpenAPI routes present | A3, V2, K1 | L11 | M |
| CA2 | Calendar shell with month and list views, multiple calendars | `src/components/atomic-crm/calendar/views/**` | Playwright: 200 fixture events render in month and list; calendar toggle hides its events | CA1, R2 | L12 | M |
| CA3 | Week and day views, time zones, recurring events display | `calendar/views/week/**` | Playwright: recurring event shows on each occurrence; time zone change shifts the display | CA2 | L13 | M |
| CA4 `[SEC]` | Appointment creation from the CRM (contact or deal page and Calendar module): title, time, location, participants (internal accounts and external addresses), written to the organizer's calendar; the CRM keeps the link (event uid, contact, deal) | `calendar/editor/**`, `server/src/calendar/appointments.ts`, `migrations/0013_appointments.sql` | Fixture: event exists in the organizer's calendar with the participants; the link row exists; a participant is not duplicated; the CRM sends no mail itself (Stalwart does); live recette in OP8 for delivery | CA1, P1, CT1 | L13 | M |
| CA5 | Participant status display, update and cancel (invitation changes sent by Stalwart) | `calendar/invitations/**` | Fixture: accepted status shown; cancel marks the event cancelled for participants | CA4 | L14 | S |
| CA6 `[SEC]` | Read-only ICS feed per user with a revocable secret token, for the Google Calendar subscription | `server/src/calendar/icsFeed.ts`, `calendar/ics/**` | Feed serves the user's events with a valid token; revoked or wrong token 404; no write route exists; token stored hashed; no other user's events in the feed | CA1 | L13 | S |

## Domain 16. App passwords and phones

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| AP1 `[SEC]` | Server: create, list and revoke per-device app passwords through the Stalwart administration API; the secret is returned once and never stored by the CRM; a user manages only their own devices | `server/src/phones/appPasswords.ts` | Fixture: secret shown once, never in logs or DB (test); revoked password fails on the fixture; user cannot list another user's devices (403) | A3, K1 | L11 | M |
| AP2 | Devices page and phone guide (Apple and Android, hosts, DAV paths, IMAP and SMTP settings) | `src/components/atomic-crm/phones/**` | Playwright: create shows the secret once, list shows device name and date, revoke removes it; guide shows the right hosts | AP1, R2 | L12 | S |

## Domain 17. End to end

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| U8 | Multi-user e2e on the Docker image with a Stalwart fixture: three accounts, login, ownership filters, mailbox isolation, Administration hidden for users, appointment with guests, app password revoke; egress test updated (only the internal Stalwart address) | `e2e/`, `scripts/smoke.ts` | All specs green in CI; the egress test fails on a deliberate public Stalwart or foreign call (verified once); matrix of A3 re-run through the UI | R2, A3, P2, CT1, AD3, ML5, CA4, AP2, C5 | L15 | L |

## Domain 18. Operator parcels (owner action)

| ID | Objective | Files | Acceptance test | Deps | Batch | Size |
|---|---|---|---|---|---|---|
| OP4 `[OP][SEC]` | Create the Stalwart administration API key (rights needed by K1 and the modules), choose the internal address the CRM uses (Docker network or loopback), create two test accounts (one with TOTP), place the key in Dokploy only | Stalwart, Dokploy (outside the repository) | Owner confirms the key exists, its rights, the internal address and that the CRM container reaches it and the public URL is not needed; key absent from chat and repository | none | L7 | S |
| OP5 `[OP][SEC]` | After R2: close the Stalwart web paths on the Internet in Traefik (`/login`, `/admin`, `/account`, OIDC authorization and token endpoints); delete the CRM OIDC client; remove `OIDC_*` variables; revoke the old OP1 token | Traefik, Stalwart, Dokploy | From outside, those paths return 403 or 404; the CRM login still works for the three accounts; no `OIDC_*` variable remains | R2, V2 | L11 | S |
| OP6 `[OP][SEC]` | Traefik routes for DAV paths and `/.well-known/caldav` and `/.well-known/carddav` under `crm.cosmohpi.com`, limited to those paths, to Stalwart; DNS checks | Traefik (outside the repository) | `curl` on the `.well-known` paths from outside answers the DAV redirect; any other Stalwart path under the CRM host stays with the CRM or returns 404; an iPhone or DAV client adds an account with an app password | V2, AP1 | L12 | S |
| OP7 `[OP]` | Create e.v@mail.theconnective.fr and e.m@mail.freshstartnettoyage.com in Administration; confirm admin@cosmohpi.com has the super-admin role; each user changes their initial password | CRM Administration | The three accounts log in; the two users see no Administration entry | AD3, OP5 | L13 | S |
| OP8 `[OP]` | Production recette: external check that the Stalwart web paths are closed; login with three accounts; send and receive a mail; appointment with one internal and one external guest delivered; one phone synced (calendar, contacts, mail); Google subscription to the ICS feed; backup first | none | Owner signs off each point (O13 to O19) in writing | U8, OP6, OP7, CA6 | L15 | M |

## Order of attack (amendment)
1. L7 and L8 first: the client port and the two spikes. Nothing in Mail, Calendar or Contacts starts before V1 and V2 report, because they decide the login method, the per-user access method, the DAV exposure and the invitation path.
2. Then authorization before modules: R1, A3, R2 settle who may see what; the modules only add routes behind A3.
3. Order of value: Contacts (the CRM already needs it), then Mail, then Calendar and appointments, then Administration screens beyond domains and accounts, then app passwords and phones. AD7 and R3 only if needed.
4. OP5 (closing Stalwart) happens only after R2 is in production, otherwise nobody can log in.
