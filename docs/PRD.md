# PRD: Internal CRM (fork of Atomic CRM)

Status: owner decisions applied, ready for validation. Date: 2026-11-29. Upstream: marmelab/atomic-crm, MIT, pinned at commit `bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf`.
Companion document: `docs/MISSION.md` (parcels, batches, sizes).

## 1. Context and problem

### 1.1 Context
The owner runs all contacts in the Stalwart mail server (JMAP Contacts at `https://mail.cosmohpi.com/jmap/`, account of the admin `g`, admin@cosmohpi.com). JMAP Contacts is verified on Stalwart 1.2.1: types `ContactCard` and `AddressBook`, capability `urn:ietf:params:jmap:contacts`. The owner wants an internal, rebranded CRM to manage clients: a spreadsheet / Kanban interface, fully configurable at runtime, operated entirely by an AI through an OpenAPI surface (consumed by Sluice, the MCP/OpenAPI gateway). It is separate from Atomail (the mail client) but must be interconnectable later. Single user (the owner). Login is delegated to Stalwart through OIDC, like Atomail. Deployed as Docker on the COSMO VPS behind Traefik, via Dokploy compose from GitHub (branch `dev`).

### 1.2 Facts from the codebase at the pinned commit
- Frontend: React 19, Vite, shadcn-admin-kit on `ra-core` 5, TanStack Query, Tailwind 4, zod 4. About 48,000 lines of `.ts`/`.tsx` under `src/` (tests and stories included; upstream docs claim ~15,000 for `atomic-crm/` alone). 43 test files, 7 Playwright specs in `e2e/`.
- Data layer is Supabase end to end:
  - `src/components/atomic-crm/providers/supabase/dataProvider.ts` (520 lines) and `authProvider.ts` (178 lines), built on `@supabase/supabase-js` and `ra-supabase-core`.
  - 20 source files import Supabase; `package.json` carries `@supabase/supabase-js`, `ra-supabase-core`, `ra-supabase-language-*`, `supabase` CLI.
  - Schema in `supabase/schemas/` (8 files, 1,346 lines): tables `companies`, `contacts`, `contact_notes`, `deals`, `deal_notes`, `sales`, `tags`, `tasks`, `configuration`, `favicons_excluded_domains`, `user_invitations`; views (`contacts_summary`, `companies_summary`, activity log), RLS policies, triggers syncing `auth.users` to `sales`, storage bucket, global search (`08_search.sql`, 196 lines). 35 migrations.
  - 6 edge functions (1,761 lines): `users`, `update_password`, `merge_contacts`, `postmark` (inbound email), `delete_note_attachments`, `mcp` (AI access through validated raw SQL).
- A `FakeRest` in-browser provider exists (`providers/fakerest/`) with a Supabase adapter emulating views and filters.
- Telemetry and third-party calls found in the code:
  1. `src/components/admin/admin.tsx`: image beacon to `shadcn-admin-kit-telemetry.marmelab.com` in production unless `disableTelemetry`.
  2. `atomic-crm-telemetry.marmelab.com/atomic-crm-telemetry` (Atomic CRM usage ping).
  3. `providers/commons/getFaviconUrl.ts`: favicon lookups to `favicon.show` and `gravatar.com`, leaking contact company domains.
- Configuration today is partly runtime (`root/config.ts` reads `window._atomicCrmConfig`, a `configuration` table feeds `ConfigurationContext`), but fields, deal stages and categories are code props of `<CRM>`, not editable data.
- Contacts are native rows (`contacts` table with email/phone JSONB); nothing links them to an external system.
- CI and deploy workflows (`.github/workflows/check.yml`, `deploy.yml`, `claude.yml`) target GitHub Pages and Supabase remote, not Docker.
- The repo ships an agent harness under `.claude/` and `harness.config.json` with Supabase-specific validation steps.

### 1.3 Problem
Atomic CRM stores contacts itself on Supabase/PostgreSQL, is configured in code, authenticates through Supabase Auth, and reports usage to a third party. None of that fits the owner's architecture: contacts are owned by Stalwart, the data store must be a single SQLite file, identity is Stalwart's, the AI is the operator, and no data may leave the VPS except calls to Stalwart.

## 2. Objectives and acceptance criteria (measurable)

| ID | Objective | Acceptance criterion |
|---|---|---|
| O1 | Stalwart is the single source of truth for contacts | The CRM `contact_refs` table holds `stalwart_id` plus mirror fields and CRM-only data. Deleting the CRM database and re-running full sync restores 100% of contacts (count equals Stalwart `ContactCard/query` total) with CRM-only data being the only loss. |
| O2 | Contact changes propagate | A contact edited in Stalwart appears in the CRM within 60 s (polling `ContactCard/changes`); an edit made in the CRM is visible in Stalwart before the UI reports success. |
| O3 | No Supabase | `grep -ri supabase` over `src/`, `server/`, `package.json`, `package-lock.json`, root configs returns 0 hits (docs/ADR history excepted); `supabase/` directory deleted. |
| O4 | SQLite WAL backend | `PRAGMA journal_mode` returns `wal` at startup (asserted by a test); one data file on one Docker volume; online backup restores in a restore test. |
| O5 | Hot configuration | Adding a custom field, a pipeline stage, or a saved view through the API or settings UI is visible in the UI without rebuild or restart, within one page refresh (test: Playwright, no server restart). |
| O6 | AI operable | `GET /openapi.json` validates against OpenAPI 3.1; 100% of routes declare request/response schemas; a contract test fails when a route lacks one; every UI action has an API route. |
| O7 | Spreadsheet and Kanban | Contacts/companies list can be shown as an editable grid (inline edit, column chooser, saved view); deals shown as Kanban whose columns come from the pipeline definition in the database. |
| O8 | Zero telemetry, closed egress | An automated test records outbound hosts during the e2e run: only the configured Stalwart host appears. Both Marmelab beacons and `favicon.show`/`gravatar.com` calls are gone. |
| O9 | Login delegated to Stalwart | The only way to open a UI session is the Stalwart OIDC flow; after the flow the CRM checks that the identity is the admin account (accountId `g`, admin@cosmohpi.com) and rejects any other identity; then it sets a session cookie. The CRM stores no password and no TOTP secret. Machine access uses separate API tokens (scoped, hashed at rest, revocable). |
| O10 | Deployable | `docker compose up` on a clean host serves the app behind Traefik labels; `/healthz` returns 200; Dokploy deploys from branch `dev`. |
| O11 | Rebranded | Name, logo, favicon, title replaced; no "Atomic CRM" string in the UI (license and provenance files excepted). |
| O12 | Auditable contact deletion | Deleting a contact in the CRM deletes it in Stalwart. Before the Stalwart destroy call, an audit entry (contact id plus contact snapshot) is written; if that write fails, no destroy call is issued (test with a failing audit store). |

## 3. Scope

### In scope
- Node 22+ TypeScript backend (`server/`) with SQLite (WAL), OIDC login, API tokens, REST API, OpenAPI document.
- Stalwart JMAP Contacts client (`ContactCard`, `AddressBook`), mirror, write-through, reconciliation, JSContact mapping.
- Replacement of the Supabase data and auth providers; removal of Supabase code and dependencies.
- Metadata-driven fields, pipelines and views; spreadsheet view.
- Local-disk attachments, search (SQLite `LIKE`; FTS5 deferred), contact merge, activity log.
- Companies, deals, tasks and notes kept as in upstream (decision Q3).
- Dockerfile, compose, Traefik labels, backup, CI.
- Rebrand, provenance and NOTICE handling, English-only documentation.

### Out of scope (this PRD)
- Atomail integration (only keep the API shape open to it).
- Multi-user, roles, invitations.
- Local passwords, TOTP, lockout (Stalwart owns identity).
- Inbound email capture (`postmark` function) and email sending.
- CardDAV.
- Mobile-specific UI beyond what upstream already gives.
- Replacing shadcn-admin-kit/`ra-core` with another UI stack.
- FTS5 search and generated columns for custom fields (deferred until the data volume asks for them).

### Forbidden
- Copying code from any repository other than the pinned fork without a pinned commit, line-by-line review, licence check and cited provenance.
- Any telemetry, analytics or third-party call; any secret in the repository; any network egress other than Stalwart.
- Storing a Stalwart token in the browser or in the SQLite file in clear text.
- Weakening or deleting a test to make a gate pass.
- Writing contacts to the CRM database as the authority (Stalwart wins on conflict for mirrored fields).
- Reusing one credential for two purposes: the OIDC login, the Stalwart service token and the Sluice API token stay distinct.

## 4. Constraints
- 100% TypeScript (frontend, backend, scripts). Node LTS in Docker; `.npmrc` `min-release-age` kept, never overridden.
- Repo rule: everything committed is in English; commits in English imperative; no AI mention in commits or docs.
- Every new dependency: exact pinned version, licence checked (MIT/Apache/BSD/ISC preferred), listed in the PR security review.
- Native module `better-sqlite3` (ADR-002) requires build tools in the Docker build stage only.
- Single process, single writer: acceptable because there is one user; WAL gives concurrent readers.
- Upstream security rules in `.claude/rules/web-security.md` apply (HSTS, CSP with nonce, no `dangerouslySetInnerHTML`).
- Login depends on Stalwart availability (ADR-006). If Stalwart is down, nobody can open a UI session; data stays readable and writable (CRM-only data) through the Sluice API token.

## 5. Dependencies
- Stalwart 1.2.1 at `mail.cosmohpi.com` with JMAP Contacts (verified) for the admin account `g`, and its OIDC provider. Two distinct credentials come from it: a service API token for sync (parcel OP1) and an OIDC client registered for the CRM (parcel OP2).
- A separate Sluice API token issued by the CRM itself (parcel A2, registered in Sluice by OP3).
- COSMO VPS with Traefik, Dokploy, a GitHub repo `theConnectiver/crm` with branch `dev`.
- Sluice, for AI consumption of the OpenAPI document.
- npm registry for the new dependencies (server framework, SQLite driver, OIDC client, OpenAPI generation).

## 6. Architecture decisions (ADRs)
All nine decisions are recorded here. Parcel F1 materializes four of them as files in `adr/` (002, 003, 004, 006); the other five stay in this table. Status "proposed" until the owner accepts.

| ADR | Decision | Alternatives | Negative consequence |
|---|---|---|---|
| 001 | Fastify + `fastify-type-provider-zod` + `@fastify/swagger`: routes defined once with zod, OpenAPI generated from them (table only) | Hono, Express + hand-written spec | Fastify plugin ecosystem to pin; zod 4 compatibility to verify at install |
| 002 | `better-sqlite3`, synchronous, SQL migrations as numbered `.sql` files, no ORM (file) | `node:sqlite`, Kysely, Drizzle | Native build step; hand-written SQL; no type inference from schema (zod row schemas compensate) |
| 003 | One generic records API driven by entity metadata (`/api/{entity}`), custom fields in a JSON `custom_data` column validated against metadata (file) | One typed route set per entity; EAV table | Custom fields cannot be indexed natively (generated columns deferred, acceptable for one user's data); generic API is less self-descriptive (mitigated by per-entity OpenAPI schemas generated from metadata) |
| 004 | Contact mirror plus write-through: `contact_refs(stalwart_id, state, mirror fields, synced_at)`; Stalwart wins for mirrored fields; the CRM writes a contact to Stalwart first, then updates the mirror from the response; delete is delete in Stalwart, preceded by an audit entry; JSContact mapped to mirror columns (file) | Full local copy as authority; no mirror (live read per request); write local, sync later | Mirror can lag up to 60 s; needs reconciliation job; a Stalwart outage blocks contact writes (CRM-only data stays editable); delete is irreversible in Stalwart (the audit snapshot is the only record) |
| 005 | Covered by ADR-004 (write-through) | | |
| 006 | Login delegated to Stalwart through OIDC, like Atomail: authorization code flow with PKCE, ID token validated (issuer, audience, nonce), identity must be the admin account (accountId `g`, admin@cosmohpi.com), then an HttpOnly SameSite=Strict session cookie. No local password, argon2id, TOTP or lockout. Machine access: separate scoped API tokens for Sluice; separate Stalwart service token for sync (file) | Local password + TOTP (rejected by the owner) | Login depends on Stalwart availability: if Stalwart is down, no UI session; data stays readable through API tokens. One identity provider, no break-glass login |
| 007 | Attachments on local disk under the data volume, referenced by path-safe ids (table only) | Object storage | Backed up with the volume only; no CDN (not needed) |
| 008 | Search by SQLite `LIKE` over the searchable columns with a per-resource cap; FTS5 deferred (table only) | FTS5 virtual tables; external engine | Slower and less relevant ranking on large data; revisit if the dataset passes tens of thousands of rows |
| 009 | Keep `ra-core` data-provider contract; write one HTTP provider against our API; keep FakeRest only for unit tests and stories (table only) | Rewrite UI data layer | `ra-core` conventions (filter operators `field@op`) leak into the API; documented in OpenAPI |

## 7. Risks

| ID | Risk | Likelihood | Impact | Action |
|---|---|---|---|---|
| R1 | Decoupling from Supabase touches 20 files and RLS-based logic (merge, search, views, activity) with silent behavior loss | High | Medium | Port parcel by parcel with the upstream tests as regression oracle; FakeRest adapter tests kept; no test weakened |
| R2 | Metadata-driven UI (custom fields, grid, hot config) is the largest unknown: upstream forms are hand-written components | High | High (O5, O7) | L parcels, deliver pipelines before the grid, accept a reduced first version (text/number/date/select/boolean field types only); split a parcel if it outgrows size L |
| R3 | Single-writer SQLite and sync jobs contend | Low | Low | WAL, short transactions, sync in the same process queue |
| R4 | AI-operated write API without human confirmation can damage data; contact deletion is irreversible in Stalwart | Medium | High | Scoped tokens (read vs write), audit log of every mutation, audit entry with snapshot before each Stalwart destroy, backup before deploy, restore test |
| R5 | Upstream drift: no easy merge of future Atomic CRM releases | Certain | Low | Accepted; upstream is a source of ideas only after this fork diverges, tracked in `UPSTREAM.md` |
| R6 | Login depends on Stalwart: an outage locks the UI | Low | Medium | Stated in ADR-006; data stays readable and writable through the Sluice API token; no second login added |
| R7 | Consolidated parcels (25 instead of 46) are larger and each carries more overrun risk | Medium | Medium | Honest sizes in `docs/MISSION.md`; split a parcel when it exceeds L, keeping its acceptance tests |

## 8. Security review (including upstream provenance)

- Read for this PRD: root `AGENTS.md`, `CLAUDE.md`, `.claude/rules/*`, `package.json`, `harness.config.json`, `LICENSE.md`, directory listings of `src/` and `supabase/`, `admin.tsx`, `getFaviconUrl.ts`, header of `supabase/functions/mcp/index.ts`, the first lines of `.github/workflows/check.yml`. Not read line by line: the rest of the 48k lines.
- Provenance: fork of marmelab/atomic-crm, MIT, copyright "2024-present, Francois Zaninotto, Marmelab", pinned commit above. Obligation: keep `LICENSE.md` and the copyright notice in all copies or substantial portions (parcel F1 adds `NOTICE` and `UPSTREAM.md`). The fork was decided by the owner, so the "no direct install" rule of the marketplace does not apply to the upstream tree itself; it still applies to every other repository.
- Taken from upstream: the whole tree, as the base. Taken as idea only: nothing else. No other external repository is used.
- Upstream executable surface to review before anyone enables it: `.claude/hooks/*.mjs`, `.claude/settings.json`, `.husky/`, `.github/workflows/*`, `scripts/*`. Parcel F1 includes a review of these and removes what is not needed. Until then, run no upstream hook or script blindly.
- Injection scan: no instruction aimed at an agent was found in the files read, beyond the repo's own legitimate agent rules. Result for the unread files: not checked.
- Existing outbound calls: the three listed in 1.2, all removed by F1; the `mcp` edge function (SQL from the model) is deleted, not ported.
- Network egress added by this project: one host, `https://mail.cosmohpi.com` (Stalwart JMAP and OIDC endpoints). Declared in config; everything else blocked by a startup allowlist and verified by a test (S1, O8).
- Secrets: Stalwart service token, OIDC client secret and session secret only in Dokploy environment variables; never in the repo, the SQLite file, logs or URLs; a test greps logs and API responses for each of them. Sluice API tokens are shown once and stored only as hashes.
- Credential separation: three distinct credentials (OIDC login session, Stalwart service token, Sluice API token); a test proves that none is accepted in place of another.
- Auth threats covered: login CSRF and code interception (OIDC state, nonce, PKCE), wrong identity (accountId and address check after the flow), session theft (HttpOnly/SameSite, short idle timeout), CSRF on mutations (SameSite plus token), token leakage (hash at rest, shown once), request flooding (rate limit), SSRF (no user-supplied URL is fetched by the server). Password brute force is out of the CRM: Stalwart handles it.
- Security triggers (`.claude/rules/security-triggers.md`): every parcel in the Server, Auth and Stalwart domains must get a security review; flagged in the parcel table.
- Rule conflicts noted: `.claude/rules/git-policy.md` says agents never push; this cadrage was pushed on the owner's explicit instruction. The harness rules mention Supabase and must be rewritten (parcel F2).

## 9. Definition of done
A parcel is done when: its acceptance test passes in CI; typecheck, lint (0 warnings) and unit tests are green; no test removed or weakened; docs updated in English; security review section present in the PR when the parcel touches a trigger area; PR targets `dev`, up to date with `origin/dev`.
The project is done when: O1 to O12 are verified on the deployed instance; a restore from backup has been rehearsed; Sluice calls the API with a scoped token; the owner has validated 20 sampled contacts against Stalwart; `grep -ri supabase` is clean.

## 10. Effort (honest estimate)
25 parcels: 1 S, 16 M, 8 L (details in `docs/MISSION.md`). Three are operator parcels (1 S, 2 M), counted as owner time, about 3 to 4 hours in total. The 22 agent parcels (14 M, 8 L), at 0.5 / 1.5 / 3.5 agent-days with review and CI loops, total about 49 agent-days. Range 38 to 65.
The previous 46-parcel draft said about 70 days. The drop comes from removing local password/TOTP/lockout, the Stalwart spike, the CardDAV fallback, the conditional OIDC parcel, generated columns and FTS5, and from fewer PR loops. It is partly offset by larger parcels with more overrun risk (R7).
Critical path: 7 batches (L0 to L6), about 22 agent-days if each batch is limited by its largest parcel. Calendar time with three parallel sessions, CI, review and owner waits: 5 to 7 weeks. The largest uncertainty is the metadata-driven UI (R2).

## 11. Decisions of the owner (closed)
- Q1: Login is delegated to Stalwart through OIDC, like Atomail. No local password, no TOTP (ADR-006).
- Q2: Deleting a contact deletes it in Stalwart. Before the Stalwart destroy call, an audit entry (id plus contact snapshot) is written (O12).
- Q3: Companies, deals, tasks and notes are kept as in upstream.
- JMAP Contacts is verified on Stalwart 1.2.1; no spike and no CardDAV fallback.
- Credentials: a service token for sync and a separate Sluice API token (scoped read/write), both distinct from the OIDC login.
No open question remains.
