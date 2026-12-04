# MISSION: breakdown into domains, sections and parcels

Date: 2026-11-29. Source: `docs/PRD.md`. One parcel = one PR to `dev` = one test session. 25 parcels. **Amended 2026-11-29: see "Amendment 2026-11-29" (new parcels L7 to L15, obsolete parcels marked SUPERSEDED). Amended 2026-11-30: see the last section, "Amendment 2026-11-30" (UI rebuild and CI redesign, batches L16 to L22; OP8 moves to L23).**
Quota classes: S about 0.5 agent-day, M about 1.5, L about 3.5 (with review and CI loop). Batches: parcels of one batch have no dependency on each other and can run in parallel; a batch starts when the previous ones are merged. Tags: `[SEC]` needs a security review (PRD section 8); `[OP]` is an operator parcel (owner action). A parcel that outgrows size L is split, keeping its acceptance tests.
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

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| F1 | Record provenance, keep MIT notice, review and prune upstream executable surface, remove all telemetry and third-party calls (two Marmelab beacons, favicon.show, gravatar), write four ADR files (002 SQLite, 003 records API, 004 mirror and write-through, 006 OIDC login) | `NOTICE`, `UPSTREAM.md`, `README.md`, `.claude/`, `.husky/`, `scripts/`, `src/components/admin/admin.tsx`, `src/components/atomic-crm/root/CRM.tsx`, `providers/commons/getFaviconUrl.ts`, `Avatar.tsx`, `adr/ADR-002`, `ADR-003`, `ADR-004`, `ADR-006` | `UPSTREAM.md` cites the pinned commit and licence; `LICENSE.md` untouched; each of `.claude/hooks`, `.husky`, `scripts` is listed as kept or removed with a reason; unit test: rendering `<CRM>` in production mode issues no request to a non-origin host; `grep -r "marmelab.com/.*telemetry\|favicon.show\|gravatar"` in `src/` is empty (tests aside); avatars fall back to initials; each ADR file has context, decision, alternatives and a "Negative" section (test fails otherwise); ADR-006 states that login depends on Stalwart availability | none | L0 | M |
| F2 **CI part SUPERSEDED 2026-11-30 (CI1, CI4)** | Replace workflows: check (lint, typecheck, unit, build, e2e), drop Pages/Supabase deploy and `claude.yml`; rewrite `harness.config.json` validation steps and the Supabase-specific harness rules | `.github/workflows/`, `harness.config.json`, `.claude/rules/*.md` | A PR with a deliberate lint error is red, a clean PR is green; no workflow mentions supabase or gh-pages | none | L0 | M |

## Domain 2. Server (Node + SQLite)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| S1 `[SEC]` | Create the `server/` workspace: Fastify, zod type provider, env config with validation, `/healthz`, minimal swagger registration, structured logs with secret redaction, test harness. SQLite via `better-sqlite3`, WAL on, migration runner (numbered `.sql`), core schema ported from `supabase/schemas/01_tables.sql` without auth/RLS tables. Egress allowlist: outbound HTTP only to configured hosts | `server/package.json`, `server/src/app.ts`, `server/src/config.ts`, `server/src/db/`, `server/src/net/egress.ts`, `server/migrations/0001_core.sql`, `server/test/` | `GET /healthz` returns 200; app refuses to start on a missing required env var; a log line never contains a value set as secret; `PRAGMA journal_mode` is `wal`; migrations apply twice idempotently; schema has `contact_refs`, `companies`, `deals`, `contact_notes`, `deal_notes`, `tasks`, `tags`, `sales` (single owner row); a request to a non-allowed host throws before connecting, including a redirect to a foreign host | none | L0 | L |
| S2 | Metadata engine: tables `entity_defs`, `field_defs` (text, number, date, select, boolean), `pipeline_defs`, `stage_defs`, `view_defs`; CRUD routes; change takes effect without restart. Validate `custom_data` against metadata on every record write | `server/src/meta/`, `server/src/records/validateCustom.ts`, `migrations/0007_meta.sql` | Test creates a field then reads the entity schema with it, same process, no restart; invalid field type rejected 422; writing a value of the wrong type for a defined field returns 422; unknown field key rejected | S1, S3 | L2 | L |
| S3 `[SEC]` | Generic records API: list with filter (`field@op`, ra-core style), sort, pagination, `Content-Range`, create/read/update/delete, `custom_data` passthrough, audit log of mutations (also used for contact deletion). OpenAPI publication: `/openapi.json` (3.1) with a contract test | `server/src/records/`, `server/src/openapi.ts`, `server/test/contract.test.ts`, `migrations/0002_audit.sql` | Table-driven tests for each operator, sort, pagination; each mutation writes an audit row; SQL injection test via filter keys and values returns 400/empty, never executes; OpenAPI validator passes; contract test fails when a route is registered without schema (verified by a failing fixture route) | S1 | L1 | L |
| S4 | Port views and search: `contacts_summary`, `companies_summary`, activity log, global search with `LIKE` and a per-resource cap (FTS5 deferred) | `migrations/0004_views.sql`, `server/src/search/` | Ported upstream cases (`08_search.sql` per-resource cap, name-match rank) pass as SQLite tests with `LIKE`; summary counts match fixture | S1 | L1 | M |
| S5 `[SEC]` | Attachments on local disk: upload, download, delete with reference check (replaces `delete_note_attachments`) | `server/src/attachments/` | Upload then download returns same bytes; path traversal names rejected; a file shared by two notes survives deleting one | S3 | L2 | M |
| S6 | Contact merge (replaces `merge_contacts` function): re-point CRM-owned data (notes, tasks, deals) to the surviving contact, update the survivor in Stalwart, delete the other contact in Stalwart through the audited delete of C3 | `server/src/contacts/merge.ts` | Fixture: two contacts with notes, tasks, deals merge into one with all relations re-pointed, one audit entry and one Stalwart delete issued (mock) | S3, C3 | L4 | M |

## Domain 3. Authentication

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| A1 `[SEC]` **SUPERSEDED 2026-11-29 (R1, R2)** | Owner login delegated to Stalwart through OIDC: authorization code flow with PKCE, state and nonce, ID token validation (issuer, audience, expiry), check that the identity is the admin account (accountId `g`, admin@cosmohpi.com), then session cookie (HttpOnly, SameSite=Strict, idle timeout), logout. Nothing local: no password, no TOTP, no lockout | `server/src/auth/oidc.ts`, `server/src/auth/session.ts`, `migrations/0005_sessions.sql` | Mock OIDC provider tests: valid admin identity logs in; another identity rejected 403; wrong issuer, wrong audience, bad nonce, replayed state rejected; cookie flags asserted; provider down returns a clear 503 and no session | S1 | L1 | M |
| A2 `[SEC]` | Sluice API tokens (read / write scopes), hashed at rest, shown once, revocable, distinct from OIDC login and from the Stalwart service token. Hardening: rate limit, security headers and CSP with nonce per `web-security.md`, CSRF check on cookie-authenticated mutations | `server/src/auth/tokens.ts`, `server/src/security/`, `migrations/0006_tokens.sql` | Read token cannot POST (403); revoked token fails (401); DB dump contains no token plaintext; an OIDC session cookie is not accepted as a bearer token and an API token cannot open a UI session; the Stalwart service token is rejected as a bearer; header assertions on every response class; cross-site POST without token rejected | A1, S3 | L2 | M |

## Domain 4. Stalwart contacts

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| C1 `[SEC]` | JMAP Contacts client library on Stalwart 1.2.1 (`ContactCard`, `AddressBook`, `urn:ietf:params:jmap:contacts`): session, `ContactCard/query`, `get`, `set`, `changes`, Bearer service token, timeouts, retry with backoff; fixture JMAP server for tests. JSContact mapping note kept: JSContact fields to mirror columns, unmapped fields preserved | `server/src/stalwart/client.ts`, `server/src/stalwart/mapping.ts`, `docs/stalwart-jscontact-mapping.md`, `server/test/fixtures/jmap-server.ts` | Tests against the fixture: pagination, `changes` with `hasMoreChanges`, set error mapping, 401 and timeout handling, JSContact round trip loses no mapped field; token never appears in logs; read-only live run by the owner with the OP1 token lists the capability and reads a few cards (no write call) | S1, OP1 | L1 | M |
| C2 `[SEC]` | Contact mirror: `contact_refs` full sync then incremental via `ContactCard/changes` state token, polling every 60 s, tombstones. Reconciliation and outage behavior: periodic full compare, drift report, sync status endpoint, CRM stays usable when Stalwart is down | `server/src/stalwart/sync.ts`, `server/src/stalwart/reconcile.ts`, `migrations/0008_mirror.sql` | Fixture: initial import of 500 cards equals count; update and delete in fixture reflect after one tick; wiping the DB and re-syncing restores all contacts; injected drift is listed by the report and repaired by the fix command; with fixture down, reads work and contact writes return 503 with retry hint | C1, S1 | L2 | L |
| C3 `[SEC]` | Write-through: create/update in Stalwart first, then update mirror from response; CRM-only fields write locally. Delete: write an audit entry (contact id plus snapshot) first, then call the Stalwart destroy, then drop the mirror row | `server/src/contacts/writeThrough.ts` | Fixture: create returns Stalwart id stored in mirror; Stalwart error leaves the mirror untouched and returns a typed error; delete writes the audit entry before the destroy call (call order asserted); a failing audit write means no destroy call is issued | C2, S3 | L3 | M |

## Domain 5. Frontend

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| U1 `[SEC]` **login part SUPERSEDED 2026-11-29 (R2)** | HTTP data provider for `ra-core` against our API (replaces `providers/supabase/dataProvider.ts`): list/one/many/create/update/delete, filter mapping, custom methods. Auth provider and login page for the OIDC flow (redirect to Stalwart, session check, logout); no credential in `localStorage` | `src/components/atomic-crm/providers/http/`, `providers/http/authProvider.ts`, `login/LoginPage.tsx` | Provider unit tests against the records API running on in-memory SQLite; upstream dataProvider tests ported and green; component test: login redirects to the OIDC provider, 401 sends back to login, logout clears the session; storage inspection shows no credential | S3, A1 | L2 | L |
| U2 (acceptance annotated 2026-12-02, see below) | Remove Supabase: `ra-supabase-*`, `@supabase/supabase-js`, `supabase` CLI, `supabase/` dir, users admin, SSO, set-password, oauth-consent, invitations. Drop demo mode and Pages deploy (FakeRest kept for unit tests and stories). Rebrand: name, logo (light/dark), title, favicon, PWA icons | `src/components/supabase/`, `src/components/atomic-crm/sales/`, `package.json`, `supabase/`, `scripts/`, `vite.demo.config.ts`, `demo/`, `public/`, `index.html`, `root/logos/`, `CRM.tsx` | `grep -ri supabase` clean (docs/ADR history excepted); typecheck, lint and unit tests green; `npm run build` passes; no `dev:demo`/`build:demo` script; FakeRest tests still green; ~~no "Atomic CRM" string in the rendered app or `index.html` (license/provenance files excepted)~~ (**replaced 2026-12-02: nom affiché COSMO CRM (capitales), logo Cosmo**) | U1, S4, S5 | L3 | M |
| U3 | Contact UI on the mirror: Stalwart-owned fields shown with a sync badge, CRM-owned fields editable, edit goes through write-through, delete shows the audited-delete behavior | `contacts/ContactInputs.tsx`, `ContactShow.tsx`, `contactModel.ts` | Playwright: edit contact name, Stalwart fixture receives it; offline fixture shows error toast and no local change; deleting a contact removes it from the fixture and leaves an audit entry | U1, C3 | L4 | M |
| U4 | Metadata-driven fields: custom fields appear in forms, lists, show and filters from `field_defs`; Settings page editors for fields and saved views with live effect | `src/components/atomic-crm/meta/`, `settings/` | Playwright: add a field via API, reload, it appears in create form and list column, value persists; create a field and a view from the Settings UI and use both immediately; no rebuild, no restart | U1, S2 | L3 | L |
| U5 **look SUPERSEDED 2026-11-30 (UX-Deals)** | Configurable pipelines: deal stages and categories read from `pipeline_defs`; Kanban built from them; Settings editor for stages | `deals/DealListContent.tsx`, `deals/dealUtils.ts`, `root/defaultConfiguration.ts`, `settings/` | Playwright: add a stage via API and via Settings, Kanban shows a new column after refresh; cards move between stages and persist | U1, S2 | L3 | M |
| U6 **look SUPERSEDED 2026-11-30 (UX-CRMContacts, UX-Companies)** | Spreadsheet view: editable grid, column chooser and order, sort, filter, saved views from `view_defs` | `src/components/atomic-crm/grid/` | Playwright: edit a cell inline, change persists; save a view, reload, view restored; 1,000-row fixture scrolls without error | U4 | L4 | L |
| U7 | Port or rewrite the 7 e2e specs against the real server; add egress-recording check (O8); extend `scripts/smoke.ts` with token read and write | `e2e/`, `playwright.config.ts`, `scripts/smoke.ts` | All specs green in CI on the Docker image; egress test fails when a foreign host is called (verified once with a deliberate call); smoke script passes against the CI stack: create record, read via token, `/openapi.json` valid | U2, U3, U4, U5, U6, S6, D1 | L5 | L |

## Domain 6. Deployment

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| D1 `[SEC]` | Multi-stage Dockerfile (build web and server, non-root, healthcheck, data volume path); compose.yml publishing 127.0.0.1 only, Traefik route via file provider documented in docs/OPERATIONS.md, Dokploy-ready; runbook stub and first smoke script (healthz, `/openapi.json`) | `Dockerfile`, `.dockerignore`, `compose.yml`, `docs/OPERATIONS.md`, `scripts/smoke.ts` | `docker build` succeeds in CI; container runs as non-root (checked); `docker compose config` valid; CI starts the stack and the smoke script passes | S1 | L1 | M |
| D2 `[SEC]` | Backup: online SQLite backup command (`VACUUM INTO` or backup API) on a schedule, retention, restore command and rehearsal test; runbook section | `server/src/ops/backup.ts`, `docs/OPERATIONS.md` | Test: back up under write load, restore into a new file, row counts equal and integrity check `ok` | S1, D1 | L2 | M |

## Domain 7. Operator parcels (owner action)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| OP1 `[OP][SEC]` **service token SUPERSEDED 2026-11-29 (OP4)** | Create the Stalwart service API token (sync only, least rights for contacts on account `g`) and hand it to the session through Dokploy/Sluice secret store, never in chat or repo. Branch protection on `dev` and `main`; configure the Haiku test session per PR | repo settings | Owner confirms the token exists, its scope, and where it is stored; owner confirms a PR cannot merge without green checks | none | L0 | S |
| OP2 `[OP]` **OIDC client part SUPERSEDED 2026-11-29 (OP5)** | DNS name, Traefik host, Dokploy application from GitHub branch `dev` **(SUPERSEDED 2026-11-30: branch `main`)** with compose, environment variables; register the OIDC client for the CRM in Stalwart (redirect URI on the new host); choose and prepare the backup destination | none | Owner confirms the URL resolves with valid TLS to `/healthz`; the OIDC client exists with the right redirect URI and its secret is only in Dokploy; backup destination and access confirmed, and the D2 copy lands there once | D1, D2 | L3 | M |
| OP3 `[OP]` | First production deploy approval, backup first, then validate 20 sampled contacts against Stalwart; check a live OIDC login as the admin account; register the OpenAPI document and a scoped Sluice API token in Sluice, run one read and one write call | none | Owner signs off the 20-contact check, the live login and the restore rehearsal; Sluice lists the tools and a write shows in the audit log | OP2, A2, S3, U7 | L6 | M |

## Order of attack
1. L0 and L1 settle the foundation, the server core, the OIDC login and the JMAP client; the Stalwart contract is already verified, so no spike is needed.
2. Deliver pipelines (U5) before the spreadsheet (U6): if R2 bites, a Kanban with configurable stages is already a usable CRM.
3. The critical path runs S1, S3, S2, U4, U6, U7, OP3; keep these on dedicated sessions and put the M parcels around them.

## Amendment 2026-11-29

Source: `docs/PRD.md` section 12. Atomail is merged into the CRM (five modules), several Stalwart accounts, own login with internal check, ownership, shared address book, appointments through JMAP Calendars, phones through DAV. Existing parcels S1-S5, A1-A2, C1-C2, D1-D2 and U1 are delivered; the amendment continues the batch numbering at L7. Quota classes, tags and batch rules are as above. Reuse from Atomail (theConnectiver/Atomail, commit `daaffef12b44e051f9f586d469d08f7f6ebcc590`): by rewrite, provenance recorded in `docs/provenance.md` (created by K1).
New domain ids: V spike, K Stalwart client, R login and users, P ownership, AD Administration, ML Mail, CA Calendar, CT Contacts, AP app passwords, plus F3, A3, C4, U8 and operator parcels OP4, OP5, OP8. Review of 2026-11-29 merged the 43 counted parcels into 24 (21 agent, 3 operator); merged ids are absorbed, never reused: P2 into P1; C5 into C4; V2 into V1; ML4, ML8, ML9 into ML1 or ML2; ML6, ML7, CT3 into ML5; CA3 into CA2; CA5 into CA4; AP2 into AP1; AD2 into AD1; OP6 into OP5; OP7 removed (the two user accounts already exist). Every module parcel also ships its OpenAPI route (O20).

### Obsolete (marked SUPERSEDED above)

| Parcel | What becomes obsolete | Replaced by |
|---|---|---|
| A1 | Public OIDC login, admin identity check | R1, R2 (R2 removes the OIDC code, variables and tests) |
| U1 (login part only) | OIDC login page and redirect | R2 (the data provider part stays) |
| OP2 (OIDC client part only) | OIDC client at Stalwart, `OIDC_*` variables | OP5 (deletes the client and the variables); DNS, Traefik host, Dokploy parts stay valid |
| OP1 | Contacts-only service token for account `g` | OP4 (administration key); the old token is revoked in OP5 |
| OP7 (draft of this amendment) | Creation of the two user accounts | Nothing: `e.v@mail.theconnective.fr` and `e.m@mail.freshstartnettoyage.com` already exist in Stalwart (created 2026-11-29, no password); AD3 adopts them, OP8 checks them |
| ADR-006 | Public OIDC decision | ADR-010 |

### Totals

24 counted parcels in 9 batches: 21 agent parcels (2 S, 13 M, 6 L) and 3 operator parcels (1 S, 2 M). Outside the count and not scheduled: R3 (conditional), AD4 (advanced admin, deferred), AD7 (deferred), CT2 (deferred). Merged parcels take the sum of their old sizes, rounded to S 0.5, M 1.5, L 3.5 days.

| Batch | Parcels | Content |
|---|---|---|
| L7 | OP4, V1 | Administration key and disposable spike accounts (OP4 first, hours); the single spike with two sections |
| L8 | K1, F3 | Stalwart client limited to transport and types; ADR-011 to ADR-014 and docs, written with the spike results |
| L9 | R1, C4, (R3) | Login server and users and roles; shared address book and mirror migration; conditional TOTP in the CRM |
| L10 | A3, R2, P1 | Global deny-by-default guard; login page and OIDC removal; ownership model and UI |
| L11 | AD1, CT1, ML1, CA1, AP1 | Administration shell, domains and DKIM; Contacts module; mail client and mailbox switcher; calendar client; app passwords server and devices page |
| L12 | AD3, ML2, CA2, CA4, OP5 | Accounts (adopts the two existing ones); folders, list, actions and folder management; calendar views; appointments and invitation status; close Stalwart web paths and open DAV routes |
| L13 | ML3, ML5, CA6 | Safe reading; compose, attachments, reply and forward, recipient autocomplete; ICS feed |
| L14 | U8 | Multi-user e2e |
| L15 | OP8 | Production recette. SUPERSEDED slot: OP8 now runs in L23, after the UI batches (Amendment 2026-11-30) |
| Not scheduled | R3, AD4, AD7, CT2 | R3 only if V1 says so; the other three are deferred and start only on the owner's request, after OP8 |

Dependencies inside a batch run in the order written (OP4 before V1, AP1 before the DAV part of OP5 is already satisfied because AP1 is in L11).

Effort: about 41.5 agent-days for the 21 counted agent parcels (2 x 0.5 + 13 x 1.5 + 6 x 3.5); the four unscheduled parcels would add 8 (R3 1.5, AD4 3.5, AD7 1.5, CT2 1.5), giving 49.5 if all were built. Range for the counted parcels: 32 to 63 days (-25% / +50%); the widest uncertainty is the spike V1, then JMAP Calendars and the mail composer. Operator time about 5 to 6 hours (OP4 1 h, OP5 2 h, OP8 2 to 3 h). Critical path, in agent-days: V1 3.5, K1 1.5, R1 1.5, A3 1.5, ML1 1.5, ML2 3.5, ML5 3.5, U8 3.5, about 20 days across L7 to L14 plus the OP8 recette; the parcels are fewer but larger than before, so the path is longer than the earlier estimate of 15 to 16 days. With three parallel sessions, CI, review and owner waits: 7 to 10 weeks calendar. The spike can reorder L9 to L12 if it forces a fallback; plan one buffer batch.

### Domain 8. Spike and foundation

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| F3 | Land ADR-010 (done in the amendment PR), write ADR-011 to ADR-014 as files with the V1 results, update `docs/OPERATIONS.md` for the new network and credentials, create `docs/provenance.md` | `adr/ADR-011..014`, `docs/OPERATIONS.md`, `docs/provenance.md` | Each ADR has context, decision, alternatives and Negative (test); provenance lists Atomail commit, licence status and "nothing copied yet" | V1 | L8 | S |
| V1 `[SEC]` | One spike, two sections, own throwaway script, no dependency on K1. Section A (login): verify credentials inside the server network with TOTP; try JMAP Basic auth on the internal URL (password plus TOTP code form), then an internal authentication endpoint; if none verifies a TOTP account, recommend R3. Section B (access, calendars, DAV): (a) server-side access to another account's mailbox, calendar and contacts with the administration key (target account id, or sharing rights); (b) a JMAP Calendars event with an internal and an external participant: delivery of iTIP; (c) CalDAV/CardDAV under `crm.cosmohpi.com` through a path-limited Traefik route: link host names, `.well-known` redirects, app password login; (d) shared address book visible to a second account. Uses only disposable accounts created for the spike and deleted at its end; never the real accounts | `docs/spikes/V1-internal-auth-access.md`, `scripts/spike-v1.ts` | Report has sections A and B and answers each point with requests and results ("proven" or "not proven"); names the login method (ADR-010 point 7), the access method retained (point 8) and the fallbacks if B(b) or B(c) fail; the script prints no credential, reads the key from the environment only, and its final step deletes the disposable accounts (verified in the report) | OP4 | L7 | L |

## Domain 9. Stalwart administration client

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| K1 `[SEC]` | Port by rewrite the transport and the generated types only (JMAP core, `x:*` administration objects, types generated from the schema JSON of Stalwart 1.2.1, error envelope) into `server/src/stalwart/admin/`; reuse the C1 transport; internal base URL and administration key from configuration. The raw key is never exported: the module exposes only `stalwartAs(actor)`, which returns a client for an `Actor` already authorized (the `Actor` type is branded and produced only by the guard of A3). Per-account access logic comes later, in ML1 and CA1 | `server/src/stalwart/admin/**`, `server/src/stalwart/admin/generated/`, `scripts/gen-stalwart.ts`, `server/test/fixtures/` | Generation is reproducible (rerun gives no diff); fixture-server tests for `Domain`, `Account`, `QueuedMessage`; no export gives access to the key (type test and import test); the key is absent from logs, from HTTP responses and from the SQLite file (three tests); client refuses a public hostname unless allowed in configuration; provenance entry added | V1, S1, C1 | L8 | M |

## Domain 10. Login, users, authorization

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| R1 `[SEC]` | Server login: verify email, password and TOTP through the method chosen in V1, create a session per user, `users` table (Stalwart account id, email, role super-admin or user), session reuse from A1 (cookie flags, idle timeout), logout, rate limit per account and per address | `server/src/auth/login.ts`, `server/src/auth/session.ts`, `server/src/auth/users.ts`, `migrations/0009_users.sql` | Fixture Stalwart: valid user logs in; wrong password 401; TOTP missing or wrong 401; unknown account 401 (no creation); super-admin role comes from configuration (`SUPER_ADMIN_EMAIL`); cookie flags asserted; rate limit blocks the 11th attempt; Stalwart down returns 503 and no session | V1, K1, A1 | L9 | M |
| R3 `[SEC]` conditional | Only if V1 shows Stalwart cannot verify TOTP accounts: TOTP managed by the CRM (secret encrypted with an environment key, enrolment page, verification) | `server/src/auth/totp.ts`, `migrations/0010_totp.sql` | Enrolment then login with a code succeeds; replayed code rejected; DB dump holds no TOTP secret in clear (test) | R1 | L9 | M |
| A3 `[SEC]` | Global authorization middleware, deny by default: every route requires a session and a policy; the only exceptions are an explicit allowlist (login, healthz). Routes authenticated by another credential (Sluice token, ICS feed token) are not on the allowlist: each declares a named policy in the guard. The guard is the only place that decides and the only producer of the `Actor` used by `stalwartAs`. A3 lands before any module that reads Stalwart data per account (ML1, CA1, CT1, AP1, AD1) | `server/src/auth/guard.ts`, `server/src/auth/policy.ts`, `server/src/auth/allowlist.ts`, `server/test/authz-matrix.test.ts`, `server/test/route-registry.test.ts` | Registry test lists every registered route and fails if one has neither a policy nor an allowlist entry (verified once by adding a bare route); request without session 401 on every non-allowlisted route; matrix: user A against user B on the routes that exist (403), user against `/api/admin/*` (403), super-admin 200; the matrix test is extended by each module parcel | R1, K1 | L10 | M |
| R2 `[SEC]` **login page look SUPERSEDED 2026-11-30 (UX-Login)** | Login page of the CRM (email, password, TOTP field shown when needed), session check, logout; remove the OIDC login: code, tests, `OIDC_*` variables, docs | `src/components/atomic-crm/login/LoginPage.tsx`, `providers/http/authProvider.ts`, `server/src/auth/oidc.ts` (deleted), `docs/OPERATIONS.md` | Component test: login succeeds, error shows on 401, TOTP field appears on demand; `grep -ri oidc` over `src/` and `server/` is empty (history and ADR excepted); no credential in `localStorage` | R1 | L10 | M |

## Domain 11. Ownership

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| P1 | Data model and UI (merges P2): `organizations` table; `owner_id` and `organization_id` on contacts (refs), companies, deals, prospects; migration assigns existing rows to the super-admin; API filters on owner and organization; default listing shows everything; owner and organization columns and filters, owner picker, organization on the contact form | `migrations/0011_ownership.sql`, `server/src/records/`, `server/src/meta/`, `src/components/atomic-crm/contacts/`, `companies/`, `deals/`, `filters/` | Migration test: every existing row gets the super-admin as owner; owner filter returns only that owner's rows; default list returns all; contact without organization is flagged as draft; Playwright: owner shown in lists, filter works, new record defaults owner to the current user | R1, R2, S3 | L10 | M |

## Domain 12. Shared address book and Contacts module

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| C4 `[SEC]` | Shared address book (merges C5): provision it in Stalwart, helper that shares it with an account (read and write) through JMAP Sharing; migrate the C2 mirror to it: copy cards from the account `g` book, rewire `contact_refs` (`stalwart_id`, address book id), dedupe, keep CRM-only data, audit entry first; switch C2 sync and C3 write-through to the shared book | `server/src/stalwart/sharedBook.ts`, `server/src/stalwart/migrateBook.ts`, `server/src/stalwart/sync.ts`, `server/src/contacts/writeThrough.ts`, `migrations/0012_book.sql` | Fixture: book created once (idempotent); sharing helper grants an account, a second account lists the same cards; fixture with 500 cards: counts equal before and after, every `contact_refs` row keeps its notes, tasks and deals, no card twice, rerun is a no-op; after the switch an edit reaches the shared book and the mirror; method matches V1 section B | K1, V1, C2, C3 | L9 | L |
| CT1 | Contacts module: list, search, card view and edit on the same data as the CRM contact screens (same API), organization shown, link to the CRM record | `src/components/atomic-crm/contactsModule/**`, `server/src/contacts/routes.ts` | Playwright: a card edited in the module shows in the CRM contact within one refresh; search finds by name and email; OpenAPI route present; matrix test extended | C4, A3, R2 | L11 | M |
| CT2 deferred | Books, groups and vCard import and export in the Contacts module | `src/components/atomic-crm/contactsModule/books/**` | Import of 500 vCards yields 500 contacts; export then import is lossless on mapped fields | CT1 | not scheduled | M |

## Domain 13. Administration module (super-admin)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| AD1 `[SEC]` | Module shell (navigation visible to the super-admin only, server guard); domains: list, create, edit, delete; DKIM: generate, show the DNS record, delete (merges AD2) | `src/components/atomic-crm/admin/**`, `server/src/admin/domains.ts`, `server/src/admin/dkim.ts` | Non-super-admin gets 403 and no menu entry; domain created appears in the fixture; delete writes an audit entry first; DKIM key generated in fixture and the DNS record text matches expected | A3, K1, R2 | L11 | M |
| AD3 `[SEC]` | Accounts: list, create (quota, password, role), edit, disable, delete (audited), and set or reset a password (super-admin only; no initial password is ever chosen by the user in the CRM). Creation writes the CRM `users` row, shares the address book (C4) and grants the access chosen in V1. Adoption: a super-admin action lists the Stalwart accounts that have no `users` row and adopts them; it is run for `e.v@mail.theconnective.fr` (role user) and `e.m@mail.freshstartnettoyage.com` (role user), which already exist in Stalwart without a password, and confirms `admin@cosmohpi.com` as super-admin | `admin/accounts/**`, `server/src/admin/accounts.ts` | Fixture: account created, `users` row exists, shared book visible to it; adoption of a pre-existing account without password creates the row with the role, shares the book, and is idempotent; after the super-admin sets a password the user can log in (R1); delete writes the snapshot before the destroy call (order asserted); no creation route outside Administration; 403 for users | AD1, R1, C4 | L12 | M |
| AD4 deferred **SUPERSEDED 2026-11-30: scheduled in SV-Server** | Advanced administration (merges AD4, AD5, AD6): aliases, groups, mailing lists; outgoing queue (list, retry, delete, detail) and server logs with filter; DMARC and TLS-RPT reports and the limited dashboard (Community data only) | `admin/aliases/**`, `admin/queue/**`, `admin/logs/**`, `admin/reports/**`, `admin/dashboard/**` | Fixture round trip for each object; queue message listed and retried; log filter returns matching lines; reports and dashboard render from fixture; 403 for users | AD1 | not scheduled | L |
| AD7 `[SEC]` deferred **SUPERSEDED 2026-11-30: scheduled in SV-System** | Antispam settings, system settings (listeners, TLS, limits), backups status page | `admin/spam/**`, `admin/server-settings/**`, `admin/backups/**` | Fixture round trip per screen; 403 for users | AD1 | not scheduled | M |

## Domain 14. Mail module

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| ML1 `[SEC]` | Server mail client over JMAP Mail: mailboxes, `Email/query`, `get`, `set`, blobs, with the per-user access method proven in V1 and built on `stalwartAs`; routes under the A3 guard; mailbox switcher for the super-admin (merges ML8), invisible for users | `server/src/mail/jmap/**`, `server/src/mail/routes/mailboxes.ts`, `src/components/atomic-crm/mail/mailbox-switch/**` | Fixture: user lists own folders; user A asking for B's folders gets 403; super-admin lists B's folders (200) and switches in the UI; a user sees no switcher; OpenAPI routes present; matrix test extended | A3, V1, K1 | L11 | M |
| ML2 | Mail module shell, folder tree with counters, message list (pagination, sort); actions (read and unread, flag, move, archive, delete, multi-select), full-text search (merges ML4); folder management: create, rename, delete, subscribe (merges ML9) | `src/components/atomic-crm/mail/folders/**`, `mail/list/**`, `mail/actions/**`, `mail/search/**`, `mail/folder-admin/**`, `server/src/mail/routes/messages.ts` | Playwright: folders show counters; list of 200 fixture messages pages without error; each action persists after refresh; search returns matches; each folder operation round-trips; delete of a non-empty folder is refused by Stalwart and shown as an error | ML1, R2 | L12 | L |
| ML3 `[SEC]` | Safe reading: sanitized HTML, no remote images by default, attachments downloaded as streams, thread | `mail/reader/**`, `server/src/mail/render/**` | Test set of hostile messages (script, tracking pixel, trap links) renders without script and without remote request; attachment downloads equal bytes | ML2 | L13 | M |
| ML5 `[SEC]` | Compose and send (merges ML6, ML7, CT3): rich-text composer, drafts, send through `EmailSubmission`, copy in Sent; attachments by blob with a server size limit and preview; reply, reply all, forward; identities and signatures; recipient autocomplete from the shared book | `mail/compose/**`, `mail/identities/**`, `server/src/mail/submit/**` | Playwright: message sent is received by a fixture mailbox and stored in Sent; draft survives reload; user cannot send as another address; 5 MB attachment sent and received intact, larger than the limit rejected with a clear message; reply fills recipient, subject prefix and quote; signature added once; three letters propose matching contacts | ML2, CT1 | L13 | L |

## Domain 15. Calendar module

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| CA1 `[SEC]` | Server calendar client over JMAP Calendars: calendars, `CalendarEvent` query, get, set, with the V1 access method and `stalwartAs`; routes under the A3 guard; CalDAV wrapper only if V1 says JMAP fails | `server/src/calendar/**` | Fixture: create, read, update, delete an event; user A cannot read B's calendar; super-admin can; OpenAPI routes present; matrix test extended | A3, V1, K1 | L11 | M |
| CA2 | Calendar shell with month, list, week and day views (merges CA3), multiple calendars, time zones, recurring events display | `src/components/atomic-crm/calendar/views/**` | Playwright: 200 fixture events render in month and list; calendar toggle hides its events; recurring event shows on each occurrence; time zone change shifts the display | CA1, R2 | L12 | L |
| CA4 `[SEC]` | Appointment creation from the CRM (contact or deal page and Calendar module): title, time, location, participants (internal accounts and external addresses), written to the organizer's calendar; the CRM keeps the link (event uid, contact, deal); participant status display, update and cancel (merges CA5) | `calendar/editor/**`, `calendar/invitations/**`, `server/src/calendar/appointments.ts`, `migrations/0013_appointments.sql` | Fixture: event exists in the organizer's calendar with the participants; the link row exists; a participant is not duplicated; accepted status shown; cancel marks the event cancelled for participants; the CRM sends no mail itself (Stalwart does); live recette in OP8 for delivery | CA1, P1, CT1 | L12 | M |
| CA6 `[SEC]` | Read-only ICS feed per user with a revocable secret token, for the Google Calendar subscription; declares its own token policy in the A3 guard | `server/src/calendar/icsFeed.ts`, `calendar/ics/**` | Feed serves the user's events with a valid token; revoked or wrong token 404; no write route exists; token stored hashed; no other user's events in the feed; registry test passes with the token policy | CA1, A3 | L13 | S |

## Domain 16. App passwords and phones

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| AP1 `[SEC]` | Server: create, list and revoke per-device app passwords through the Stalwart administration API; the secret is returned once and never stored by the CRM; a user manages only their own devices. Devices page and phone guide (Apple and Android, hosts, DAV paths, IMAP and SMTP settings) (merges AP2) | `server/src/phones/appPasswords.ts`, `src/components/atomic-crm/phones/**` | Fixture: secret shown once, never in logs or DB (test); revoked password fails on the fixture; user cannot list another user's devices (403); Playwright: create shows the secret once, list shows device name and date, revoke removes it; guide shows the right hosts | A3, K1, R2 | L11 | M |

## Domain 17. End to end

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| U8 | Multi-user e2e on the Docker image with a Stalwart fixture: three accounts, login, ownership filters, mailbox isolation, Administration hidden for users, appointment with guests, app password revoke; egress test updated (only the internal Stalwart address); the route-registry test of A3 runs in this suite | `e2e/`, `scripts/smoke.ts` | All specs green in CI; the egress test fails on a deliberate public Stalwart or foreign call (verified once); matrix of A3 re-run through the UI | R2, A3, P1, CT1, AD3, ML5, CA4, AP1, C4 | L14 | L |

## Domain 18. Operator parcels (owner action)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| OP4 `[OP][SEC]` | Create the Stalwart administration API key (rights needed by V1, K1 and the modules), choose the internal address the CRM uses (Docker network or loopback), create the disposable spike accounts (one with TOTP; created for V1 and deleted at its end), place the key in Dokploy and in the spike's environment only, never in the repository | Stalwart, Dokploy (outside the repository) | Owner confirms the key exists, its rights, the internal address, that the CRM container reaches it and the public URL is not needed; key absent from chat and repository; the V1 report confirms the disposable accounts are deleted | none | L7 | S |
| OP5 `[OP][SEC]` | After R2 and AP1 are in production: close the Stalwart web paths on the Internet in Traefik (`/login`, `/admin`, `/account`, OIDC authorization and token endpoints); delete the CRM OIDC client; remove `OIDC_*` variables; revoke the old OP1 token. Open the Traefik routes for DAV paths and `/.well-known/caldav` and `/.well-known/carddav` under `crm.cosmohpi.com`, limited to those paths, to Stalwart; DNS checks (merges OP6) | Traefik, Stalwart, Dokploy | From outside, the closed paths return 403 or 404; the CRM login still works for the three accounts; no `OIDC_*` variable remains; `curl` on the `.well-known` paths answers the DAV redirect; any other Stalwart path under the CRM host stays with the CRM or returns 404; a DAV client adds an account with an app password | R2, V1, AP1 | L12 | M |
| OP8 `[OP]` | Production recette. First, accounts: the super-admin sets a password for `e.v@mail.theconnective.fr` and `e.m@mail.freshstartnettoyage.com` in Administration (AD3), hands it over, each user logs in on the CRM page and changes nothing else; the two users see no Administration entry; the book is shared with both. Then: external check that the Stalwart web paths are closed; login with three accounts; send and receive a mail; appointment with one internal and one external guest delivered; one phone synced (calendar, contacts, mail); Google subscription to the ICS feed; backup first | none | Owner signs off each point (O13 to O19) in writing, including the login test of the two existing accounts | U8, OP5, CA6, AD3 | L23 (L15 slot superseded) | M |

## Order of attack (amendment)
1. L7 first: OP4, then the single spike V1. Nothing else starts before V1 reports, because it decides the login method, the per-user access method, the DAV exposure and the invitation path.
2. L8: K1 limited to transport, types and `stalwartAs(actor)`; ADRs written with the spike results. K1 gives no per-account access; that comes with ML1 and CA1.
3. Authorization before modules: R1 (L9), then A3, the global deny-by-default guard (L10), before any parcel that reads Stalwart data per account (CT1, ML1, CA1, AP1, AD1, all L11 or later).
4. Order of value: Contacts, then Mail, then Calendar and appointments, then app passwords and phones. R3, AD4, AD7 and CT2 only if needed or asked.
5. OP5 (closing Stalwart) happens only after R2 and AP1 are in production, otherwise nobody can log in or sync.

## Amendment 2026-11-30

Source: `docs/PRD.md` section 13 (decisions E1 to E14, objectives O21 to O27), `docs/design/ui-spec.md`. The interface inherited from Atomic CRM is rebuilt on the owner-approved Atomail mockup (Claude design canvas, 8 screens; not copied into the repository), and the CI is redesigned. Batch numbering continues after L15; the batches run L16 to L22, then OP8 in L23. Quota classes, tags and batch rules are as above; the last column is the quota class (S about 0.5 agent-day, M about 1.5, L about 3.5).
New ids: UL0 (UI lot 0), UX (screen), SV (server functions behind a screen), CI, OPC (operator, CI). Every module parcel still ships its OpenAPI route (O20).

### Superseded by this amendment (marked above)

| Parcel | What becomes obsolete | Replaced by |
|---|---|---|
| U5 (look only) | Kanban presentation | UX-Deals (behaviour kept: columns from `pipeline_defs`) |
| U6 (look only) | Editable grid presentation | UX-CRMContacts, UX-Companies (behaviour kept: inline edit, column chooser, saved views) |
| R2 (login page look) | Atomic CRM login page styling | UX-Login (R2 behaviour kept) |
| AD4, AD7 (deferred) | Deferral | SV-Server (absorbs AD4), SV-System (absorbs AD7) |
| F2 (CI part) | GitHub `check` workflow as the single gate | CI1, CI4 |
| OP2 (Dokploy branch `dev`) | Dokploy application on `dev` | Dokploy on `main` (done 2026-11-30 16:36 UTC), CI5 |
| Repository rule "Haiku session is the merge gate" | Gate by Haiku 5.5 session | CircleCI scoped gate (CI1, CI2); Haiku is the fallback (CI5) |
| CADRAGE-CI steps D6 (20-PR proof) and OP-3 (switch decision) | Proof then switch | Dropped (E11) |

### Common acceptance of every UI parcel (UA)

A UI parcel is accepted only if all of these hold, on top of its own criteria:

1. Screenshots at 1440 and 390 px are attached to the PR and match the mockup or `docs/design/ui-spec.md`; the orchestrator compares them before merge.
2. All text is French (formal "vous"), including empty states, errors, dates and plurals; the parcel adds its keys in its own `providers/commons/messages/<screen>.fr.ts` file.
3. One surface: no frame, shadow or background nested in another frame. Amendment 2026-12-02 (owner decision): no focus outline on large containers any more; keyboard focus visible only, on the control. No column, pane, list, table, grid, card, whole dialog, sidebar or reading area draws a focus outline or ring (no `:focus-within` frame on a layout container, whatever the way focus got there). Keyboard focus (`:focus-visible`, never on a mouse click) is shown discreetly on the small control: the field (its field box, one surface), button, link, checkbox, tab, active list row. One outline at a time, never a box inside a box. A list that takes focus by script keeps its keyboard navigation and draws nothing on the container; the active row carries the mark. Component tests assert the container draws none and the control draws one; the `/mail` e2e at 1440 and 390 px asserts a click in the list frames no column and Tab marks the control. ~~one focus outline, carried by the container (`:focus-within`)~~ replaced 2026-12-02.
4. Zero HTTP 4xx or 5xx, zero console error and zero CSP violation on load of the screen (O23).
5. The existing behaviour tests of the screen stay green; no test is removed or weakened; new behaviour has a test derived from the criteria.
6. The same route works at 1440 and 390 px (O21).

### Totals

30 agent parcels (14 S, 15 M, 1 L) and 2 operator parcels, in 7 batches (L16 to L22); OP8 keeps its own batch L23. About 33 agent-days (range 25 to 50); operator time about 2 hours.

| Batch | Parcels | Content |
|---|---|---|
| L16 | OPC2 (operator step, done before the batch starts), OPC1, UL0-1, UL0-2, UL0-3, UL0-4, CI1 | Operator CI setup; UI lot 0 (tokens, shell and routes, language, broken data); CircleCI light lane |
| L17 | UX-Mail, UX-Calendar, UX-Contacts, UX-Devices, SV-System, CI2, CI3, CI4 | Messaging screens; antispam and system server functions; affected-files scoping; secret and egress test; GitHub heavy lane |
| L18 | SV-Server, SV-AIAccess, SV-Settings, CI5 | Real server functions behind the screens that have none; regime and deployment doc |
| L19 | UX-Server, UX-System, UX-AIAccess, UX-Settings | Server and Tools screens |
| L20 | UX-Login, UX-Home, UX-CRMContacts, UX-Companies | Derived screens, first part |
| L21 **SUPERSEDED 2026-12-01: see Amendment 2026-12-01** | UX-Deals, UX-Tasks, UX-Tags, UX-Misc | Derived screens, second part |
| L22 | UX-Acceptance | Acceptance sweep on the whole interface |
| L23 | OP8 | Production recette (replaces the L15 slot) |

No dependency inside a batch: every dependency of a parcel is in an earlier batch, as in the file header rule. The only prerequisite that is not a parcel of the batch is OPC2, an operator step done before L16 starts; CI1 (L16) needs its live run. OP8 runs in L23, after L22 (PRD 13.8); its old L15 slot is superseded.

### Domain 19. UI lot 0 (batch L16)

Disjoint file sets: only UL0-1 changes `src/index.css` and the primitives of `src/components/ui/` (except `sonner.tsx`, which belongs to UL0-4); only UL0-2 changes `root/CRM.tsx` and `layout/*`; only UL0-3 changes `i18nProvider.ts` and the catalogues; only UL0-4 changes the provider, `sonner.tsx` and the two server files. UL0-1 to UL0-4 run in parallel.

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| UL0-1 | Tokens and primitives: Atomail CSS variables (light and dark), Inter, button, field, tabs, badge, dialog, toast tokens (the toast component `sonner.tsx` belongs to UL0-4), empty state; focus carried by the container | `src/index.css`, `src/components/ui/*` except `sonner.tsx`, `src/components/admin/{data-table,list,theme-mode-toggle,not-found}.tsx` | Component tests: field focus outline is on the wrapper and not doubled on the input; dark and light tokens both defined; primitives render at 40 px height; existing component tests green; UA 1 to 3 on a token sample page | none | L16 | M |
| UL0-2 | Shell and routes: sidebar with the groups Messagerie, CRM, Serveur, Outils (Serveur and Accès IA entries for the super-admin only), brand "Cosmo", top bar with command palette and contextual primary button, footer avatar, horizontal row below 760 px; one set of routes for desktop and phone; remove `/sales` and its menu entry; keep `/tags` as a CRM group entry "Étiquettes" (rebuilt by UX-Tags, E14) | `src/components/atomic-crm/layout/*`, `root/CRM.tsx`, `search/*` | Playwright: at 1440 and 390 px every route of `docs/design/ui-spec.md` opens and none shows "Page manquante"; a user sees no Serveur or Accès IA entry (extends O13); palette opens with Ctrl+K and navigates; `/sales` no longer exists and `/tags` opens; UA | none | L16 | M |
| UL0-3 | Language: default locale `fr` with no browser detection; merge of per-screen catalogues; hard-coded strings translated ("No results found.", "Toggle theme", "File *", pagination `%{offsetEnd}/%{total}`); release-notes text removed or rewritten | `providers/commons/{i18nProvider,frenchCrmMessages,englishCrmMessages}.ts`, `providers/commons/messages/`, `admin/{file-input,pagination}.tsx` | Unit test: with `navigator.languages = ["en-US"]` the locale is `fr`; a scan of the French catalogue finds no missing key used by `src/`; component test: empty list, pagination and file input render in French (O22) | none | L16 | S |
| UL0-4 | Broken data: alias `sales` to `users` in the provider (reads and the owner picker), `configuration` handled without a 400 (the app starts on its defaults), toast styles allowed by the CSP (nonce or own toast) | `providers/http/dataProvider.ts`, `ownership/useOwnership.ts`, `src/components/ui/sonner.tsx`, `server/src/static.ts`, `server/src/records/entities.ts` | Provider test: `sales` list returns the users; no request to `/api/configuration/1` answers 400; browser run on load of `/contacts/create`, `/companies/create`, `/deals`, `/settings`: zero 4xx, zero CSP violation, an error toast is styled (O23); server test: CSP header carries the nonce | none | L16 | S |

Acceptance of the lot: the `/sales` route no longer exists; the `/#/configuration` route in the UI no longer shows 404 and the `/api/configuration/1` call no longer answers 400; no 400 on load; no CSP error; French locale with an en-US browser; shell screenshots at 1440 and 390 px match the spec; every listed screen reachable on phone.

### Domain 20. CI (batches L16, L17 and L18)

Roles: CircleCI is the light lane (lint, types, unit, build, server); GitHub Actions is the heavy lane on demand (Docker, e2e). The CI tests `dev` and only the modified files. Haiku 5.5 sessions are the fallback when credits or minutes run out. Production deploys from `main`.

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| OPC1 `[OP]` | Establish why GitHub Actions stopped (no run since 2026-11-29 20:06 UTC; pull requests #43 to #47 had zero runs) and restore it: repository Settings, Actions, General, "Actions permissions"; the Actions tab banner; account billing state | GitHub settings (outside the repository) | Owner gives the line read; a manual dispatch of a workflow creates a run | none | L16 | S |
| OPC2 `[OP][SEC]` | Operator step done before batch L16 starts (CI1 needs its live run). Follow `theConnectiver/crm` in CircleCI (branch `dev`, config `.circleci/config.yml`) in the organization the owner chooses; project settings: build of fork pull requests off, secrets to fork builds off, auto-cancel of redundant builds on, dynamic config off; no context and no variable created; read plan, credits and usage | CircleCI (outside the repository) | Owner confirms the settings and gives the credit figures; project settings read back conform | none | L16 (before the batch starts) | S |
| CI1 | `.circleci/config.yml` light lane: lint, typecheck, unit (projects `app`, `claude`, `scripts`), build, server typecheck and test; triggers on push to `dev` and on pull requests into `dev`; images pinned by `@sha256` (Node 24.21 as in `.nvmrc`); no third-party orb; cache keyed on the lockfile | `.circleci/config.yml`, `scripts/ci/ciConfig.test.ts` | A pull request with a deliberate lint error is red, a clean one is green (shown once on `dev`); static test: every image is pinned by digest, no `orbs:` key, no secret-looking value; median under 10 minutes on a small change | OPC2 (for the live run) | L16 | M |
| CI2 | Affected-files scoping: a script lists the files modified against `origin/dev` and selects the checks: modified test files and the tests that import a modified source file (vitest related mode), the server tests only when `server/` changed; a lockfile or configuration change runs the typecheck and build that read it and never the whole suite (E13); wired into the CI1 configuration | `scripts/ci/affected.ts`, `scripts/ci/affected.test.ts`, `.circleci/config.yml` | Unit tests of the selector: a change in `src/components/atomic-crm/mail/` selects mail tests only; a change in `server/src/auth/` selects server auth tests only and no front test; a doc-only change selects nothing and the gate is green; a modified lockfile or configuration file selects typecheck and build only, never the whole suite (E13); a test file removed or reduced in the diff fails the gate (no test weakened) | CI1 | L17 | M |
| CI3 `[SEC]` | Secret and egress test for the CI: a helper that fails when a fake secret planted in the environment appears in logs, URLs, headers or bodies; the existing egress test (O8, only the configured Stalwart address) stays in the scoped run when `server/` changes | `scripts/ci/secretLeak.test.ts`, `server/src/**/egress*.test.ts` (kept) | Test red when a fake secret is injected into a log line or a request, green otherwise; no secret value in the repository (grep) | CI1 | L17 | S |
| CI4 `[SEC]` | GitHub heavy lane: replace the `check` workflow by `heavy.yml` with `workflow_dispatch` only, input `zone` (docker, e2e, all), timeout of 30 minutes or less, read-only permissions, actions pinned by SHA, no `pull_request_target`; the root and server jobs leave GitHub (CircleCI carries them); update the CI paragraphs of `.claude/rules/validation-commands.md` and the validation notes in `harness.config.json` | `.github/workflows/heavy.yml`, `.github/workflows/check.yml` (removed), `.claude/rules/validation-commands.md`, `harness.config.json` | The workflow linters of the owner's skills (`check_workflow.py`, `check_securite.py`) return 0; one manual dispatch of zone `docker` runs and ends; no job runs on push or pull request | CI1, OPC1 | L17 | M |
| CI5 | Regime written in `docs/OPERATIONS.md`: who does what (CircleCI light and scoped, GitHub heavy on demand, Haiku 5.5 fallback declared in the pull request when credits or minutes are out); production deploys from `main` only, promotion `dev` to `main` by the principal orchestrator, database backup before every production deploy; Dokploy application tracks `main`. Follow-up outside this repository, listed in the PR: the marketplace skills `tests-haiku`, `budget-minutes-ci`, `concevoir-workflow-ci` | `docs/OPERATIONS.md` | Review: the section answers who runs what for a pull request, a push to `dev`, a heavy run, a promotion; no sentence says that Dokploy follows `dev`; the backup-before-deploy step is there | CI1, CI4 | L18 | S |

### Domain 21. UI screens (batches L17, L19, L20, L21)

Each parcel rebuilds one screen on `docs/design/ui-spec.md` and meets the common acceptance UA. Dependencies include UL0-1 to UL0-4. Screens the mockup lacks are derived in the same language. Behaviour tests already present for the screen stay green.

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| UX-Mail | Courrier (mockup Main): three panes with rules, boxes, folders, labels, hidden addresses panel, advanced search, bulk actions, floating composer; folder administration moves into a per-folder context menu; folder names by JMAP role (Réception, Envoyés, Brouillons, Corbeille, Pourriel) | `src/components/atomic-crm/mail/**` | UA; Playwright: no permanent "Nouveau dossier", "Renommer" or "Supprimer" form; a folder with role inbox shows "Réception"; each ML2 and ML5 action still persists; one focus outline per pane container; bulk action on 3 selected messages | UL0-1..4, ML5, ML3 | L17 | M |
| UX-Calendar | Agenda: frameless grid, "Mes agendas" with colours and readable names, pending invitations (Accepter, Peut-être, Refuser), "Nouvel événement", tabs Mois, Liste, Semaine, Jour; short localized time zone list | `calendar/views/**`, `calendar/editor/**`, `calendar/invitations/**` | UA; Playwright: calendar names are readable (no raw email); time zone picker lists French names, fewer than 60; invitation answer round-trips; existing CA2 and CA4 tests green | UL0-1..4, CA2, CA4 | L17 | M |
| UX-Contacts | Contacts (address book): list and card, "Expéditeurs sans fiche", link to the CRM record; books and vCard or CSV import only if CT2 exists, otherwise not drawn | `src/components/atomic-crm/contactsModule/**` | UA; Playwright: a card edited shows in the CRM record within one refresh (extends O17); no inert control; existing CT1 tests green | UL0-1..4, CT1 | L17 | S |
| UX-Devices | Appareils: tabs (Profil Apple guide, Mots de passe actifs, appareils connectés, abonnement ICS replacing `/calendar-feed`), app password secret shown once | `phones/*`, `calendar/ics/*` | UA; Playwright: tabs reachable at 390 px; secret shown once; revoke works; `/calendar-feed` redirects to the tab; existing AP1 and CA6 tests green | UL0-1..4, AP1, CA6 | L17 | S |
| UX-Server | Domaines et comptes: tabs Vue d'ensemble, MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT; services, "À traiter", accounts, aliases, lists, queues; super-admin only | `src/components/atomic-crm/admin/**` | UA; Playwright: user gets 403 and no entry; every tab shows data from the fixture; account create, disable, delete (audited) still work; existing AD1 and AD3 tests green | UL0-1..4, SV-Server, AD3 | L19 | M |
| UX-System | Antispam et système: DMARC and TLS reports, thresholds, always-allow and always-block lists, learning, logs, backups, certificates; super-admin only | `src/components/atomic-crm/system/**` | UA; Playwright: each block reads and writes through its server function in the fixture; a function the server cannot serve is not drawn | UL0-1..4, SV-System | L19 | M |
| UX-AIAccess | Accès IA: API address, active keys ("Aucune clé." when empty), create and revoke, action log, rights per domain; super-admin only | `src/components/atomic-crm/ai-access/**` | UA; Playwright: create a key shows the secret once; revoked key disappears; the page no longer shows `undefined/functions/v1/mcp`; log lists the key's actions | UL0-1..4, SV-AIAccess | L19 | S |
| UX-Settings | Réglages and profile: identity read from `users`, signature, auto-reply, Sieve filters ("Règles"), theme, sessions; no passkeys; no Supabase MCP block | `src/components/atomic-crm/settings/*` | UA; Playwright: signature saved is used on a new message; auto-reply and a filter round-trip through the fixture; sessions list shows the current one and revokes another; `/settings` loads without `configuration` 400 | UL0-1..4, SV-Settings | L19 | M |
| UX-Login | Login derived in the Atomail language: one screen (email, password, 6-digit code when needed), brand "Cosmo"; sign-up, forgot-password and OAuth-consent pages removed | `src/components/atomic-crm/login/*`, `src/components/supabase/*`, `root/CRM.tsx` (route list only, after UL0-2) | UA; component tests of R2 stay green (401 error, code field on demand, no credential in `localStorage`); no sign-up route remains | UL0-1..4, R2 | L20 | S |
| UX-Home | Home derived: no Supabase stepper; a start page with the user's next tasks, latest activity and shortcuts, in the shell language | `src/components/atomic-crm/dashboard/*` | UA; test: no "Installer Atomic CRM" or "Et ensuite ?" text; each shown item links to a working route | UL0-1..4 | L20 | S |
| UX-CRMContacts | CRM contact records derived: list, show, edit, create, owner and organization columns and filters; grid look from the spec | `src/components/atomic-crm/contacts/*`, `filters/*` | UA; Playwright: the "Responsable de compte" picker lists the users; create, edit and filter by owner work; inline edit and saved view (U6 behaviour) still persist | UL0-1..4, P1 | L20 | M |
| UX-Companies | Companies derived: list, show, edit, create in the spec language | `src/components/atomic-crm/companies/*` | UA; Playwright: create and edit a company; ownership fields work; list shows 200 fixture rows | UL0-1..4, P1 | L20 | S |
| UX-Deals | Deals derived: board with columns from the pipeline definition, deal sheet, create and edit | `src/components/atomic-crm/deals/*` | UA; Playwright: a stage added by API shows as a column after refresh; a card moves between stages and persists (U5 behaviour) | UL0-1..4, P1 | L21 | M |
| UX-Tasks | Tasks and notes derived: a real Tasks screen (the `/tasks` page is blank on desktop today), notes inside records and notes shown in the contact record; the Tags page is rebuilt by UX-Tags | `tasks/*`, `notes/*` | UA; Playwright: create, complete and filter a task; notes add and edit in a record; `/tasks` shows rows at 1440 and 390 px | UL0-1..4 | L21 | S |
| UX-Tags | Tags page rebuilt (E14, not removed): list, create, edit, colour, delete, in the spec language; reached from the CRM sidebar group as "Étiquettes"; tags still filter contacts and companies | `src/components/atomic-crm/tags/*` | UA; Playwright: create, rename, recolour and delete a tag; a tag assigned to a contact shows in the record and filters the contact list; `/tags` opens at 1440 and 390 px | UL0-1..4 | L21 | S |
| UX-Misc | Not-found page, import page rewritten in French, release-notes page removed or rewritten, `sales/*` deleted | `misc/*`, `sales/*` (removal), `components/admin/not-found.tsx` | UA; Playwright: import page has no English label; an unknown route shows the French not-found page with a way back; no import of `sales/*` remains (typecheck) | UL0-1..4 | L21 | S |
| UX-Acceptance | Acceptance sweep on the whole interface: walk every route at 1440 and 390 px, scan rendered text for English, record network and console errors, assert the focus rule, rerun the U8 specs | `e2e/ui-recette.spec.ts`, `e2e/**` (selectors by role and label only) | O21 to O24 verified by the specs; all U8 specs green; screenshot set for the owner | all UX parcels, U8 | L22 | M |

### Domain 22. Server functions behind screens that had none (batches L17 and L18)

The mockup screens Antispam et système, Accès IA and Réglages (signature, Sieve filters) have no server function today. Each parcel starts by a fixture round trip per function through `stalwartAs(actor)` (K1) under the A3 guard, with OpenAPI routes (O20) and the O15 matrix extended. A function Stalwart does not serve is reported and its control is not drawn (R14). All are `[SEC]`. Disjoint files: SV-Server mounts its routes from `server/src/admin/index.ts`, SV-AIAccess from `server/src/auth/token-routes.ts`, and SV-System (L17) and SV-Settings (L18) each add one mount line in `server/src/app.ts` in different batches, so those two edits are sequential and never concurrent (the parcel confirms the mount point) and extends the O15 matrix in its own test file next to its routes, never in a shared matrix file. SV-System is in L17 because UX-System (L19) depends on it and it shares no file with the L17 screens.

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| SV-Server `[SEC]` | Advanced administration for Domaines et comptes (absorbs AD4): DNS records to publish per domain (MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT) and their check, aliases, groups and mailing lists, outgoing queue (list, retry, delete, detail), "À traiter" items; every destructive call writes an audit entry first | `server/src/admin/{dns,aliases,lists,queue}.ts`, `server/src/admin/index.ts` (mount) | Fixture round trip per object; queue message listed then retried; DNS record text matches the expected value; delete writes the audit entry first (test with a failing audit store: no call); non-super-admin 403 | AD1, AD3, K1, A3 | L18 | L |
| SV-System `[SEC]` | Antispam and system settings (absorbs AD7): DMARC and TLS-RPT reports, spam thresholds, allow and block lists, learning, server logs with filter, backups status, certificates status | `server/src/admin/{spam,reports,logs,backups,certificates}.ts`, `server/src/app.ts` (mount) | Fixture round trip per function; log filter returns matching lines only; report list renders from fixture; writes audited; 403 for users | AD1, K1, A3 | L17 | M |
| SV-AIAccess `[SEC]` | AI access: API address from configuration, list, create and revoke keys, action log, rights per domain, on the A2 token store (extend A2 only if per-domain rights are missing); the secret is shown once and stored hashed | `server/src/tokens/`, `server/src/admin/aiAccess.ts`, `server/src/auth/token-routes.ts` (mount) | Secret returned once, never in logs or DB (test); revoked key answers 401; the log shows the key's actions; a key scoped to a domain cannot touch another (403); super-admin only | A2, A3 | L18 | S |
| SV-Settings `[SEC]` | Settings functions: signature per identity (reuse ML5 identities), auto-reply (JMAP vacation response), Sieve filters (create, edit, enable, order, delete; method confirmed in the parcel: JMAP Sieve or ManageSieve through the internal URL), CRM sessions list and revoke for the signed-in user | `server/src/settings/{signature,autoReply,sieve,sessions}.ts`, `server/src/app.ts` (mount) | Fixture: signature saved is returned and used on a new draft; auto-reply on and off round-trips; a Sieve script is created, listed, disabled and deleted; user A cannot read B's filters (403); revoke ends the other session | ML5, A3, K1, R1 | L18 | M |

### Order of attack (amendment 2026-11-30)

1. OPC2 first, before L16 starts (owner, about 2 hours with OPC1); OPC1 runs in L16 in parallel with UL0-1 to UL0-4 and CI1 (disjoint files). CI2 follows CI1 in L17.
2. Every UI parcel waits for the four UL0 parcels (tokens, shell, language, data), because they hold the shared files.
3. Server functions (SV-System in L17, the others in L18) have no UI dependency: they may start earlier on a free session, but are listed after the messaging screens to respect the session quota.
4. Order of value inside the screens: Courrier, Agenda, Contacts, Appareils; then Serveur, Système, Accès IA, Réglages; then the derived CRM screens (including Étiquettes).
5. The recette UX-Acceptance closes L22; OP8 (production recette) runs after it, in L23.

## Amendment 2026-12-01

Source: `docs/PRD.md` section 13 (decisions E15 to E19). Owner decisions of 2026-12-01: he accepted the recommendations of the agent on these points. Four parcels are added (SV-TaskOwner, SV-MultiSession, CLEAN-Legacy, UX-ContactsGrid), UX-Tasks is split off to batch L21b, and batch L21 is postponed until the weekly quota reset (2026-12-07 04:00 UTC). The batch table below replaces the 2026-11-30 table; L22 and L23 are unchanged.

Note (not a decision): production. `dev` was promoted to `main` on 2026-12-01, after a database backup. Done.

### Domain 23. Parcels added 2026-12-01

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| SV-TaskOwner `[SEC]` | Owner of a task (E15): `owner_id` (integer, references `users(id)`) on tasks; defaults to the current user on create; existing tasks filled with the super-admin id; the API and the entities expose and accept `owner_id`; the e-mail written into `sales_id` is no longer used by the server | `server/src/db/migrate.ts` and its migration file, `server/src/records/entities.ts`, `server/src/records/routes.ts`, `server/src/records/service.ts`, tests beside them | Migration applies on a fixture database; existing tasks get the super-admin id; a task created without owner gets the current user; a non super-admin cannot set another user as owner (403); OpenAPI lists `owner_id` | S3, A3 | L21 | M |
| SV-MultiSession `[SEC]` | Several sessions per user (E16): `onePerUser: true` removed from the sign-in; a cap on live sessions per user (named constant set in the parcel; beyond it the oldest session ends); revocation from Réglages > Sessions already delivered by SV-Settings | `server/src/auth/login.ts`, `server/src/auth/session.ts`, `server/src/settings/sessions.ts`, their tests | Two sign-ins give two live sessions and both answer; sign-in beyond the cap ends the oldest session only; revoking one session leaves the other; no test still asserts a single session per user | SV-Settings, A2 | L21 | S |
| CLEAN-Legacy | Legacy CRM settings and dead code removed (E17): `src/components/atomic-crm/settings/SettingsPage.tsx` and its test, `src/components/admin/login-page.tsx` (link to `/forgot-password`), Supabase paths of `providers/supabase/authProvider.ts` if dead, `e2e/signup.spec.ts`, `e2e/onboarding.spec.ts`, `disableEmailPasswordAuthentication` and `googleWorkplaceDomain` in `root/config.ts`, and the orphan dashboard widgets DealsChart, HotContacts, LatestNotes, DealsPipeline; each item only when it has no remaining use | the files and exports listed above | Typecheck and build green with each removal; a grep finds no import of a removed item; no test of a live function is removed (the test list of live modules is unchanged); `/settings` still loads the new Réglages screen | UX-Login, UX-Home, UX-CRMContacts, UX-Companies | L21 | S |
| UX-ContactsGrid | Editable grid of the CRM contacts (E18, U6 behaviour, absent from `src/` today): inline edit persisted, column chooser and order persisted, saved views on the existing `views` server routes | `src/components/atomic-crm/contactsModule/**` or `src/components/atomic-crm/contacts/**` (the one the CRM contact list uses at parcel start), `server/src/records/views-routes.ts` (calls only) | UA; Playwright: edit a cell inline, reload, the value persists; hide or move a column, reload, the choice is kept; save a view, reload, the view is restored; 1,000-row fixture renders and scrolls without error | UL0-1..4, UX-CRMContacts | L21 | M |

### Changed parcel: UX-Tasks (batch L21b)

UX-Tasks (2026-11-30 table) keeps its objective and acceptance, with these additions: dependency SV-TaskOwner; batch L21b (after L21, before L22); the "mes tâches" filter uses `owner_id`; the home NextTasks component reads "mes prochaines tâches" for the signed-in user; the writing of `sales_id` as an e-mail is corrected in `tasks/AddTask.tsx` and `tasks/TaskCreateSheet.tsx`.

### Batch table (replaces the 2026-11-30 table)

| Batch | Parcels | Content |
|---|---|---|
| L16 | OPC2 (operator step, done before the batch starts), OPC1, UL0-1, UL0-2, UL0-3, UL0-4, CI1 | as before |
| L17 | UX-Mail, UX-Calendar, UX-Contacts, UX-Devices, SV-System, CI2, CI3, CI4 | as before |
| L18 | SV-Server, SV-AIAccess, SV-Settings, CI5 | as before |
| L19 | UX-Server, UX-System, UX-AIAccess, UX-Settings | as before |
| L20 | UX-Login, UX-Home, UX-CRMContacts, UX-Companies | as before |
| L21 (postponed until 2026-12-07 04:00 UTC) | SV-TaskOwner, SV-MultiSession, CLEAN-Legacy, UX-ContactsGrid, UX-Deals, UX-Tags, UX-Misc | Server owner and sessions; legacy cleanup; editable grid; derived screens, second part |
| L21b | UX-Tasks | Tasks by owner; needs SV-TaskOwner from L21 |
| L22 | UX-Acceptance | Acceptance sweep on the whole interface, unchanged |
| L23 | OP8 | Production recette, unchanged |

No dependency inside a batch. UX-Tasks waits for L21 (SV-TaskOwner), hence L21b. CLEAN-Legacy depends only on L20 screens.

### Totals (after 2026-12-01)

34 agent parcels (16 S, 17 M, 1 L): the 30 of the 2026-11-30 amendment plus the 4 parcels above. Agent effort at 0.5 / 1.5 / 3.5 days: 8 + 25.5 + 3.5 = 37 agent-days; range 28 to 56 (-25% / +50%). The operator parcels are unchanged.

## Amendment 2026-12-02 (owner decision)

Nom affiché COSMO CRM (capitales), logo Cosmo (CosmoGo avatar mark; favicon and PWA icons). This replaces the U2 acceptance "no \"Atomic CRM\" string" (struck above), PRD O11, and the "brand Cosmo" of E2 and UL0-2. No other change to the plan.

## Amendment 2026-12-02 (owner decision): icon actions

Amendement 2026-12-02 (décision du propriétaire) : actions en boutons icône avec infobulle, 1 action = 1 icône unique.

Parcel UX-IconActions-1 converts the text buttons of Courrier, Agenda, the top bar, the account menu and Home to icon buttons (registry `misc/actionIcons.ts`, component `IconAction`, tooltip and accessible name). Contacts, companies, deals, tasks, settings, administration and system are converted in a second parcel, once their current lots are merged. See PRD 13.2, E21.

## Amendment 2026-12-02 (night): batch L24, finish the open work

Source: handoff of 2026-12-02. Three branches were pushed unfinished and unverified (`claude/fin-agenda` 9dc9e66, `claude/fin-flaky` 5a926a3, `claude/fin-mail-fr` 799ea7f) and one server bug was found. Batch L24 finishes them; each parcel continues from its branch head and opens one PR to `dev`. No dependency inside the batch. Batch L21 stays postponed until 2026-12-07 04:00 UTC.

### Domain 24. Finish the open work (batch L24)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| FIN-Agenda | Finish the Agenda text and layout pass started on `claude/fin-agenda`: editor strings in the i18n catalogue, one term "événement", time zones in French, a single h1 "Agenda", month-view day button named "Ouvrir <date>, N événements" with "+N" beyond 4 dots, phone breakpoint 760 px replaced by 768 px | the 18 files of the branch (calendar module, `providers/commons/messages/calendar.fr.ts`, `MailModulePage`, `TaskFormContent`, `SessionsPanel`, `clear-input-button`) and their tests | UA; unit tests assert each string and the "+N" rule; one h1 per Agenda page; no `760` breakpoint left in `src/`; Playwright screenshots at 360 and 390 px of month, week and editor show no overflow | none | L24 | M |
| FIN-Flaky | Remove the causes of the intermittent tests, never by weakening a test: `NoteInputs` (frozen clock, started), e2e h1 "Contacts", `20-acceptance-mobile` "contact: delete" (slow DELETE), vitest `AdministrationPage` "adds a domain" under load, `ReglagesPage` "focus outline", `08-agenda` guest 429 | the six tests and the code under them | Each of the six passes 10 runs in a row (logged); no test removed, skipped or loosened; root cause named per test in the PR body | none | L24 | M |
| FIN-MailFr | French subjects and templates of the auth e-mails, started on `claude/fin-mail-fr`: `supabase/config.toml`, `supabase/config.e2e.toml`, test `scripts/mail-templates-fr.test.ts`; check every e-mail the `server/` sends is French too | the branch files, `server/src/**` mail senders if any English text remains | Test asserts French subjects and bodies; a grep of `server/src` mail senders finds no English user-facing text; typecheck and tests green | none | L24 | S |
| SV-CalReply `[SEC]` | `POST /api/calendar/accounts/:accountId/events/:eventId/reply` finds the reply address through `listMailAccounts` (as #120), not the `users` table, so a mailbox without a `users` row can answer an invitation | `server/src/calendar/routes.ts`, its test | Test: reply from a mailbox with no `users` row succeeds; reply on another user's account stays 403 under `applyPolicy`; existing reply tests unchanged | none | L24 | S |

### Next (framing only, no parcel yet)

1. P0 Web Push notifications (VAPID, one subscription per device; new mail, invitation, event reminder, overdue task): new outbound traffic to the Apple, Google and Mozilla push services; waits for the owner's approval.
2. Proof that an external invitation reaches Stalwart (OP8).
3. D32 Courrier labels and masked addresses (probe M0, then E1, E2, A1, A2).
4. "High-end" gap analysis against Google Calendar, Fastmail, Superhuman, Attio, HubSpot and Pipedrive, with no keyboard shortcuts and drag and drop first; it becomes a PRD and plan amendment frozen in its own docs PR.

## Amendment 2026-12-02 (night): Web Push notifications, batches L25 to L34

Source: `docs/PRD.md` section 14 (owner approval of 2026-12-02 for push service traffic). Batches L25 to L34 run after L24; they may run before the postponed L21 because they share no files with it.

### Domain 25. Web Push notifications

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| PUSH-ADR | ADR for `web-push` (exact pin, transitive review, `min-release-age` check); Stalwart 1.2.1 spike on `Email/changes` and `CalendarEvent/changes` | `adr/`, `docs/spikes/` | ADR merged; spike notes show the change calls working or a documented polling fallback | none | L25 | S |
| PUSH-1 | Migration `0023_push.sql` (`push_subscriptions`, `push_prefs`, `push_cursors`, `push_sent`), config (VAPID env, feature off when unset; superseded by PUSH-KEYS, 2026-12-03), compose passthrough, OPERATIONS env rows | `server/migrations/0023_push.sql`, `server/src/config.ts`, `compose.yml`, `docs/OPERATIONS.md` | Migration test; config test: unset env disables the feature (superseded by PUSH-KEYS, 2026-12-03); private key never in `/api/*`, logs or `config.js` | none | L25 | S |
| PUSH-2 `[SEC]` | Endpoint guard (suffix hosts `.push.apple.com`, `fcm.googleapis.com`, `.push.services.mozilla.com`, `.notify.windows.com`; https, 443, no IP literal), subscription routes, public key, prefs, rate limits, own rows only | `server/src/push/endpointGuard.ts`, `server/src/push/routes.ts`, `server/src/app.ts`, `server/src/openapi.ts` | N7 host cases; create and delete own only, another user's endpoint 404; duplicate endpoint upserts; limits give 429 | PUSH-ADR, PUSH-1 | L26 | M |
| PUSH-6 | Service worker in injectManifest mode with push (always `showNotification`) and notificationclick (same-origin url only), precache rules kept | `src/sw.ts`, `vite.config.ts`, registration code | SW unit test with a fake `self`; foreign url ignored; build precache has no html | PUSH-ADR | L26 | M |
| PUSH-3 `[SEC]` | Sender with `web-push`: encryption, TTL, urgency, topic, 404/410 prune, failure count, concurrency 4, timeout 10 s, no redirects, guard before every send, test route | `server/src/push/sender.ts`, `server/package.json`, lockfile | Fake push service: 201 updates `last_success_at`; 404 and 410 delete; 5 failures delete; payload decrypts with the subscription keys and has only the 4 fields; blocked host never called | PUSH-2 | L27 | M |
| PUSH-4 | Scheduler (`sync.ts` pattern, injectable clock) and mail trigger (cursor per user, inbox only, coalescing, own sent skipped) | `server/src/push/scheduler.ts`, `server/src/push/triggers/mail.ts`, `server/src/mail/jmap/` | Fake JMAP: one push per new mail with sender and subject; burst gives one "N new messages"; restart does not resend; user without subscription not polled | PUSH-3 | L28 | M |
| PUSH-5 | Calendar triggers (invitation, reminder at start minus 10 min) and overdue digest at 08:00 Europe/Paris, `push_sent` idempotency | `server/src/push/triggers/calendar.ts`, `server/src/push/triggers/tasks.ts` | Clock tests: reminder once per event and user; invitation only for an attendee; digest only own tasks, none if none overdue; disabled pref sends nothing | PUSH-3 | L28 | M |
| PUSH-7 | Réglages > Notifications panel: per-device and per-trigger switches, iOS install hint, denied state, test button, icon buttons from `misc/actionIcons.ts`, French | `src/components/atomic-crm/settings/NotificationsPanel.tsx`, `ReglagesPage.tsx`, `settingsApi.ts`, `misc/actionIcons.ts` | UA; component tests for unsupported, iOS not installed, denied, off, on; permission asked only after a click | PUSH-2, PUSH-6 | L29 | M |
| PUSH-E2E | Playwright with mocked `PushManager` and `Notification`, fake push service, two-user isolation | `e2e/push.spec.ts`, `e2e/multi-user/` | Subscribe, test push, unsubscribe; user B cannot delete user A's subscription; switches persist after reload | PUSH-4, PUSH-5, PUSH-7 | L30 | M |
| OP-PUSH1 `[OP][SEC]` | SUPERSEDED by PUSH-KEYS (amendment 2026-12-03): no operator key generation | Dokploy | n/a | none | L25 | S |
| OP-PUSH2 `[OP]` | SUPERSEDED by PUSH-KEYS, reduced to: redeploy, and check `/api/push/public-key` answers for a signed-in user | Dokploy compose | `/api/push/public-key` answers for a signed-in user on prod | PUSH-KEYS, PUSH-3 | L33 | S |
| OP-PUSH3 `[OP]` | Recette on an installed iPhone (iOS 16.4+), Android and desktop | devices | Owner signs N1 to N4 on each platform; a tap opens the right page | OP-PUSH2, PUSH-E2E | L34 | M |

No dependency inside a batch. Totals: 10 agent parcels (3 S, 7 M) and 2 operator parcels (OP-PUSH2 reduced to a redeploy check, OP-PUSH3 unchanged); OP-PUSH1 superseded.


### Domain 25 amendment 2026-12-03: server-generated VAPID keys

Source: `docs/PRD.md` section 14.8. The operator path for the VAPID key pair is blocked, so the server generates the key file itself. OP-PUSH1 and OP-PUSH2 are superseded by PUSH-KEYS.

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| PUSH-KEYS | Server-generated VAPID key file when the env pair is unset (`vapid-keys.json` next to `DATABASE_PATH`, mode `0600`, temp file then rename); env pair wins; half-set env fails startup; `VAPID_SUBJECT` defaults to `mailto:` + `SUPER_ADMIN_EMAIL` | `server/src/config.ts`, `server/src/push/vapidKeys.ts` (new), `docs/OPERATIONS.md`, `compose.yml` comment | First start creates a valid `0600` file and push is on; restart reuses the file; env pair wins over the file; half-set env fails startup with a clear message; corrupt file fails startup naming the file; the key never appears in logs | PUSH-1 | L32 | S |

## Amendment 2026-12-04: batch L35, push hardening and D32 probe

Source: `docs/PRD.md` section 14.9 (owner order of 2026-12-04). Batch L35 runs in parallel with the high-end UI audit.

### Domain 26. Push hardening and D32 probe

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| PUSH-PIN `[SEC]` | (a) Resolve the endpoint host, refuse private, loopback, link-local and multicast addresses, connect to the checked address | `server/src/push/sender.ts`, `server/src/push/endpointGuard.ts`, tests | Endpoint whose host resolves to 127.0.0.1, 10.x, 169.254.x or ::1 is refused before any connection; a public address sends; the socket connects to the address that was checked | PUSH-3 | L35 | M |
| PUSH-RESYNC | (b) Resync the device subscription when the Notifications panel opens | `src/components/atomic-crm/settings/NotificationsPanel.tsx`, `pushSupport.ts`, `settingsApi.ts`, tests | Component tests: unknown browser subscription is re-posted on open; missing browser subscription deletes the server row of this device; no permission prompt on open | PUSH-7 | L35 | S |
| PUSH-CLEAN | (c) Remove dead `!config.push` guards, type `Config.push` non-null, race-free VAPID key file | `server/src/config.ts`, `server/src/push/vapidKeys.ts`, `server/src/push/routes.ts`, `server/src/push/sender.ts`, `server/src/app.ts`, tests | Typecheck with `Config.push` non-null; two concurrent first resolves end with one file and the same pair in both; existing push tests green | PUSH-KEYS | L35 | S |
| PROBE-D32 | (d) Spike on Stalwart labels (JMAP keywords and mailboxes) and masked addresses (aliases) | `docs/spikes/d32-labels-masked.md` | Spike notes run against the Stalwart fixture or documented API, with the recommended data model and the parcels it implies | none | L35 | S |

No dependency inside the batch. Totals: 4 agent parcels (3 S, 1 M). Runs in parallel with the high-end UI audit; shares no files with UI parcels except PUSH-RESYNC (Notifications panel).

## Amendment 2026-12-04: interconnected product, batches L36 to L41

Source: `docs/PRD.md` section 15 (owner report of 2026-12-04). Batches A to F map to L36 to L41. `[SEC]` marks parcels touching auth, mail parsing of untrusted input, outbound mail or a new dependency. The detection corpus is `docs/spikes/int-detection-corpus.md` (input of INT-6).

### Domain 27. Interconnection (INT)

| ID | Objective | Files | Acceptance test | Deps | Batch | Quota class |
|---|---|---|---|---|---|---|
| INT-0 | Settle by experiment how Stalwart 1.2.1 handles inbound iMIP, attendee replies and authentication headers, and record the decision (runs with the mailbox available; documents the gap if no external sender, D-I6) | `docs/spikes/INT-stalwart-itip.md`, throwaway script under `scripts/` (not committed) | Notes show, with the best available sender: (1) whether a received `REQUEST` appears in the calendar, (2) whether a CalDAV `PUT` of an attendee copy sends a `REPLY`, (3) whether `Authentication-Results` is readable via JMAP, (4) whether `CalendarEvent/query` filters by `uid`; ends with the chosen insertion path or the documented fallback, and states the gap if no real external sender was used | none | A (L36) | S |
| INT-1 `[SEC]` | Read the `text/calendar` part of a message on the server and return a typed invitation with the state of the local copy | `server/src/calendar/icsInbound.ts` (new), `server/src/mail/render/invitationRoute.ts` (new), `server/src/app.ts` (register) | Fixtures (Gmail, Outlook, Apple, Zoom, Teams, Calendly, OVH) return method, uid, sequence, start and end in UTC with zone, organizer, attendees and verified flag; an `.ics` of 300 KB, 200 attendees or malformed returns "no invitation" (no 500); user B asking for user A's message gets 404 | none | A (L36) | M |
| INT-4 | Resolve an address to the CRM context (contact, company, open deals, open tasks, last exchanges, next appointment) | `server/src/mail/people/people.ts`, `peopleRoute.ts` (new), `server/src/app.ts` | For a known address the answer lists the matching contact, company, only open deals and tasks and at most 5 exchanges; unknown address returns empty; user B cannot read user A's exchanges; no mail body in the answer | none | A (L36) | S |
| INT-6 `[SEC]` | Detect French appointments in free text on the server with `chrono-node` and a guard layer, measured on the corpus | `server/src/intake/frenchAppointments.ts` (new), `server/test/fixtures/fr-appointments.json` (corpus from `docs/spikes/int-detection-corpus.md` plus 100 held-out sentences), `adr/ADR-0xx-chrono-node.md`, `server/package.json`, `server/package-lock.json`, `server/src/intake/detectRoute.ts` | Corpus gate: precision of cards at least 95 %, recall at least 85 %, exact time at least 95 %, 0 cards on the 15 negatives (including "on se voit bientôt" and "il y a 14 invités"), each parse under 20 ms, pathological 100 KB input under 100 ms; quoted lines and signatures ignored | none | A (L36) | M |
| INT-9 `[SEC]` | Create a task from a mail with a stored link between them | `server/migrations/0024_mail_links.sql` (or 0025), `server/src/mail/links/links.ts`, `linksRoute.ts`, `mail/reader/ReaderActions.tsx`, `misc/actionIcons.ts` | One icon creates a task (text from subject, owner = current user, contact = sender, created first if missing) and a `mail_links` row; undo removes both; user B cannot list user A's links; audit row written | none | A (L36) | M |
| INT-17 | Remove the Ctrl/Cmd+K shortcut and its hint, keep the search button (owner no-shortcut rule) | `src/components/atomic-crm/search/GlobalSearchButton.tsx`, tests | Pressing Ctrl/Cmd+K does nothing; the search button still opens search; no shortcut hint is rendered | none | A (L36) | S |
| INT-2 `[SEC]` | Show an invitation card in the mail view with Accepter, Peut-être, Refuser icons that add the event and send the `REPLY` (D-I5), and make the Agenda `/reply` route send it too | `src/components/atomic-crm/mail/reader/cards/ReaderCards.tsx` (new), `cards/InvitationCard.tsx` (new), `MessageReader.tsx`, `server/src/calendar/invitationAnswer.ts` (new), `misc/actionIcons.ts` | Opening a mail with an invitation shows the card at 390 px; tapping Accepter adds the event (appears in the Agenda) and an iMIP `REPLY` reaches the organizer fixture; a second tap changes the answer; unverified sender shows a warning and no auto action; undo toast removes the event | INT-0, INT-1 | B (L37) | M |
| INT-3 `[SEC]` | Insert verified invitations as tentative automatically (D-I2), update them by `SEQUENCE` and cancel them on `CANCEL`, per-user switch | `server/src/intake/invitationScanner.ts` (new), `server/migrations/0024_intake.sql` (new, `intake_log`, cursor), `src/components/atomic-crm/settings/` (switch), `server/src/app.ts` | With the switch on, a verified `REQUEST` appears as tentative within 90 s and the organizer fixture receives nothing; the same uid is never duplicated; higher sequence updates; `CANCEL` cancels; unverified sender adds nothing; switch off adds nothing; one account failing does not stop the others | INT-0, INT-1 | B (L37) | M |
| INT-12 | Show a timeline of mails, events, notes and tasks on contact and company records | `server/src/records/timeline.ts`, `timelineRoute.ts` (new), `contacts/ContactShow.tsx`, `contacts/ContactTimeline.tsx` (new), `companies/` | The contact page shows the four kinds merged by date, each row opens its screen; no mail body, only subject, date, direction; at 390 px one column; empty state in French | INT-4 | B (L37) | M |
| INT-14 | Extend global search to mails and events | `server/src/records/search.ts`, `server/src/mail/search/` (new), `src/components/atomic-crm/search/GlobalSearchButton.tsx`, `searchModel.ts` | A query returns matching mails (subject, sender) and events (title, place) next to CRM results, each opening its screen; another user's mail never appears; query over 8 words handled as today | INT-17 | B (L37) | M |
| INT-5 | Show a correspondent panel beside the message (bottom sheet on a phone) with one-icon contact creation | `src/components/atomic-crm/mail/panel/ContactPanel.tsx` (new), `mail/MailModule.tsx`, `misc/actionIcons.ts` | At 1440 px the panel is a right column; at 360, 390 and 430 px it opens from an icon as a sheet with 44 px targets; for an unknown sender the single icon creates the contact (undo toast) and the panel refills; no text buttons | INT-4 | C (L38) | M |
| INT-7 | Show a "Rendez-vous détecté" card with one add icon, prefilled from the thread | `mail/reader/cards/AppointmentSuggestionCard.tsx` (new), `ReaderCards.tsx` (one line), `mail/reader/readerApi.ts`, `misc/actionIcons.ts`, `calendar/editor/appointmentForm.ts` (prefill helper) | Opening a mail saying "rdv mardi 14h au bureau" shows the card with title, time, place and participants; one tap creates the event (undo toast); dismiss hides it for that message and is logged; a mail without intent shows nothing | INT-2, INT-6 | C (L38) | M |
| INT-10 | Create a note on the sender's record from a mail (D-I3) | `mail/reader/ReaderActions.tsx`, `server/src/mail/links/links.ts`, `misc/actionIcons.ts` | One icon adds a note with subject, date, sender and link, no body; the note shows "depuis un courrier" and opens the message only for the mailbox owner; undo removes it | INT-9 | C (L38) | S |
| INT-13 | Link participants to contacts and an event to a deal in the event editor and on deal and contact pages | `calendar/editor/AppointmentEditor.tsx`, `appointmentForm.ts`, `NewEventDialog.tsx`, `deals/DealShow.tsx`, `contacts/ContactShow.tsx` (appointments block) | Typing in the participants field suggests contacts; saved participants show as chips linking to the record; choosing a deal stores `deal_id`; the deal and contact pages list their appointments | none | C (L38) | M |
| INT-8 | Let the user drag a mail onto an agenda day to create an event from it | `mail/list/MessageList.tsx` (drag source), `calendar/views/MonthView.tsx`, `TimeGridView.tsx` (drop targets), `calendar/views/CalendarModule.tsx` | Dragging a mail onto a day creates an event prefilled from the mail (detected hour if that day, else the slot hour) and shows an undo toast; works with touch long-press; an icon alternative exists in the card | INT-7 | D (L39) | S |
| INT-15 | Make push notifications open the exact message, event or task | `server/src/push/triggers/calendar.ts`, `tasks.ts`, `src/sw.ts`, `calendar/views/CalendarModule.tsx` (open `?event=`) | Tapping an invitation notification opens the Agenda on that event; a task digest opens the tasks list; an unknown id falls back to the list without error | INT-2, INT-3 | D (L39) | S |
| INT-11 | Create a deal from a mail, and link a mail by dropping it on a deal card | `deals/DealCard.tsx`, `DealColumn.tsx`, `mail/list/MessageList.tsx`, `server/src/mail/links/links.ts`, `misc/actionIcons.ts` | One icon creates a deal (name from subject, contact = sender, company by domain); dropping a mail on a card links it and adds a note; dropping on a column creates the deal at that stage; undo works; keyboard-free | INT-9, INT-8 | E (L40) | M |
| INT-16 | Acceptance run of the whole interconnected flow at three phone widths | `e2e/interconnect.spec.ts` (new) | Playwright at 360, 390 and 430 px: receive an iMIP fixture, accept it, see it in the Agenda; open a French "rdv mardi 14h" mail, add it with one tap; create task, note and deal from a mail; contact timeline shows all; Ctrl/Cmd+K does nothing; zero console error, zero text button, targets at least 44 px | INT-1 to INT-15, INT-17 | F (L41) | S |

Dependency check: no dependency inside a batch; every dependency sits in an earlier batch. INT-14 depends on INT-17 (same file `GlobalSearchButton.tsx`, so INT-17 lands first).

### Batches

| Batch | Parcels | Why together |
|---|---|---|
| A (L36) | INT-0, INT-1, INT-4, INT-6, INT-9, INT-17 | spike, server-only parcels with new files and one migration, shortcut removal; no shared file |
| B (L37) | INT-2, INT-3, INT-12, INT-14 | reader card host, scanner, contact timeline, search: four separate areas |
| C (L38) | INT-5, INT-7, INT-10, INT-13 | panel in `MailModule`, card registry line, one reader action, event editor |
| D (L39) | INT-8, INT-15 | drag source plus agenda drop, push links |
| E (L40) | INT-11 | needs the drag source of INT-8 and `mail_links` |
| F (L41) | INT-16 | acceptance run after everything |

Totals: 18 parcels (7 S, 11 M, no L). Effort at 0.5 and 1.5 days: 7 x 0.5 + 11 x 1.5 = 20 agent-days; range 15 to 30 (-25 % / +50 %). Widest uncertainty: INT-0 (Stalwart iTIP behaviour, R-I1; D-I6 pending), then INT-3 (background load, R-I4) and INT-6 (corpus precision, R-I3).
