# PRD: Internal CRM (fork of Atomic CRM)

Status: draft for owner review. Date: 2026-11-29. Upstream: marmelab/atomic-crm, MIT, pinned at commit `bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf`.
Companion document: `docs/MISSION.md` (parcels, batches, sizes).

## 1. Context and problem

### 1.1 Context
The owner runs all contacts in the Stalwart mail server (JMAP Contacts / CardDAV at `https://mail.cosmohpi.com/jmap/`, account of the admin `g`). The owner wants an internal, rebranded CRM to manage clients: a spreadsheet / Kanban interface, fully configurable at runtime, operated entirely by an AI through an OpenAPI surface (consumed by Sluice, the MCP/OpenAPI gateway). It is separate from Atomail (the mail client) but must be interconnectable later. Single user (the owner). Deployed as Docker on the COSMO VPS behind Traefik, via Dokploy compose from GitHub (branch `dev`).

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
Atomic CRM stores contacts itself on Supabase/PostgreSQL, is configured in code, authenticates through Supabase Auth, and reports usage to a third party. None of that fits the owner's architecture: contacts are owned by Stalwart, the data store must be a single SQLite file, the AI is the operator, and no data may leave the VPS except calls to Stalwart.

## 2. Objectives and acceptance criteria (measurable)

| ID | Objective | Acceptance criterion |
|---|---|---|
| O1 | Stalwart is the single source of truth for contacts | The CRM `contact_refs` table holds `stalwart_id` plus mirror fields and CRM-only data. Deleting the CRM database and re-running full sync restores 100% of contacts (count equals Stalwart `Contact/query` total) with CRM-only data being the only loss. |
| O2 | Contact changes propagate | A contact edited in Stalwart appears in the CRM within 60 s (polling `Contact/changes`); an edit made in the CRM is visible in Stalwart before the UI reports success. |
| O3 | No Supabase | `grep -ri supabase` over `src/`, `server/`, `package.json`, `package-lock.json`, root configs returns 0 hits (docs/ADR history excepted); `supabase/` directory deleted. |
| O4 | SQLite WAL backend | `PRAGMA journal_mode` returns `wal` at startup (asserted by a test); one data file on one Docker volume; online backup restores in a restore test. |
| O5 | Hot configuration | Adding a custom field, a pipeline stage, or a saved view through the API or settings UI is visible in the UI without rebuild or restart, within one page refresh (test: Playwright, no server restart). |
| O6 | AI operable | `GET /openapi.json` validates against OpenAPI 3.1; 100% of routes declare request/response schemas; a contract test fails when a route lacks one; every UI action has an API route. |
| O7 | Spreadsheet and Kanban | Contacts/companies list can be shown as an editable grid (inline edit, column chooser, saved view); deals shown as Kanban whose columns come from the pipeline definition in the database. |
| O8 | Zero telemetry, closed egress | An automated test records outbound hosts during the e2e run: only the configured Stalwart host appears. Both Marmelab beacons and `favicon.show`/`gravatar.com` calls are gone. |
| O9 | Single-user auth | Login requires the chosen factor(s); 5 failed attempts trigger a lockout window; API tokens are scoped, hashed at rest, revocable. |
| O10 | Deployable | `docker compose up` on a clean host serves the app behind Traefik labels; `/healthz` returns 200; Dokploy deploys from branch `dev`. |
| O11 | Rebranded | Name, logo, favicon, title replaced; no "Atomic CRM" string in the UI (license and provenance files excepted). |

## 3. Scope

### In scope
- Node 22+ TypeScript backend (`server/`) with SQLite (WAL), auth, REST API, OpenAPI document.
- Stalwart JMAP Contacts client, mirror, write-through, reconciliation.
- Replacement of the Supabase data and auth providers; removal of Supabase code and dependencies.
- Metadata-driven fields, pipelines and views; spreadsheet view.
- Local-disk attachments, search (SQLite FTS5), contact merge, activity log.
- Dockerfile, compose, Traefik labels, backup, CI.
- Rebrand, provenance and NOTICE handling, English-only documentation.

### Out of scope (this PRD)
- Atomail integration (only keep the API shape open to it).
- Multi-user, roles, invitations, SSO for several people.
- Inbound email capture (`postmark` function) and email sending.
- Mobile-specific UI beyond what upstream already gives.
- Replacing shadcn-admin-kit/`ra-core` with another UI stack.

### Forbidden
- Copying code from any repository other than the pinned fork without a pinned commit, line-by-line review, licence check and cited provenance.
- Any telemetry, analytics or third-party call; any secret in the repository; any network egress other than Stalwart.
- Storing a Stalwart API key in the browser or in the SQLite file in clear text.
- Weakening or deleting a test to make a gate pass.
- Writing contacts to the CRM database as the authority (Stalwart wins on conflict for mirrored fields).

## 4. Constraints
- 100% TypeScript (frontend, backend, scripts). Node LTS in Docker; `.npmrc` `min-release-age` kept, never overridden.
- Repo rule: everything committed is in English; commits in English imperative; no AI mention in commits or docs.
- Every new dependency: exact pinned version, licence checked (MIT/Apache/BSD/ISC preferred), listed in the PR security review.
- Native module `better-sqlite3` (ADR-002) requires build tools in the Docker build stage only.
- Single process, single writer: acceptable because there is one user; WAL gives concurrent readers.
- Upstream security rules in `.claude/rules/web-security.md` apply (HSTS, CSP with nonce, no `dangerouslySetInnerHTML`).

## 5. Dependencies
- Stalwart at `mail.cosmohpi.com` with JMAP Contacts enabled for the admin account `g` and an API key (operator parcel O7.1). Whether the installed Stalwart version exposes `urn:ietf:params:jmap:contacts` (RFC 9610, JSContact) is unverified: spike C4.0 settles it; CardDAV is the fallback (C4.5).
- COSMO VPS with Traefik, Dokploy, a GitHub repo `theConnectiver/crm` with branch `dev`.
- Sluice, for AI consumption of the OpenAPI document.
- npm registry for the new dependencies (server framework, SQLite driver, auth hashing, TOTP, OpenAPI generation).

## 6. Architecture decisions (ADRs)
Each ADR is materialized in `adr/` by parcel F1.4. Status "proposed" until the owner accepts.

| ADR | Decision | Alternatives | Negative consequence |
|---|---|---|---|
| 001 | Fastify + `fastify-type-provider-zod` + `@fastify/swagger`: routes defined once with zod, OpenAPI generated from them | Hono, Express + hand-written spec | Fastify plugin ecosystem to pin; zod 4 compatibility to verify at install |
| 002 | `better-sqlite3`, synchronous, SQL migrations as numbered `.sql` files, no ORM | `node:sqlite`, Kysely, Drizzle | Native build step; hand-written SQL; no type inference from schema (zod row schemas compensate) |
| 003 | One generic records API driven by entity metadata (`/api/{entity}`), custom fields in a JSON `custom_data` column validated against metadata | One typed route set per entity; EAV table | Custom fields cannot be indexed natively (generated columns added on demand); generic API is less self-descriptive (mitigated by per-entity OpenAPI schemas generated from metadata) |
| 004 | Contact mirror: `contact_refs(stalwart_id, etag/state, mirror fields, synced_at)`; Stalwart wins for mirrored fields; CRM stores only id plus CRM-owned data | Full local copy as authority; no mirror (live read per request) | Mirror can lag up to 60 s; needs reconciliation job; live-only would make lists and spreadsheet sort/filter too slow |
| 005 | Write-through: CRM writes a contact to Stalwart first, then updates the mirror from the response | Write local, sync later | A Stalwart outage blocks contact edits (CRM-only data stays editable) |
| 006 | Auth: local password (argon2id) + TOTP, session cookie (HttpOnly, SameSite=Strict) for the UI; scoped bearer tokens for machines. OIDC via Stalwart kept as a later parcel (A3.4) | Stalwart OIDC from day one (as Atomail) | Two secrets to manage; no single sign-on with Atomail until A3.4. Pending owner choice (question Q1) |
| 007 | Attachments on local disk under the data volume, referenced by path-safe ids | Object storage | Backed up with the volume only; no CDN (not needed) |
| 008 | Search by SQLite FTS5 virtual tables updated by the records layer | LIKE queries; external engine | FTS tables need rebuild on tokenizer change |
| 009 | Keep `ra-core` data-provider contract; write one HTTP provider against our API; keep FakeRest only for unit tests and stories | Rewrite UI data layer | `ra-core` conventions (filter operators `field@op`) leak into the API; documented in OpenAPI |

## 7. Risks

| ID | Risk | Likelihood | Impact | Action |
|---|---|---|---|---|
| R1 | Stalwart lacks usable JMAP Contacts, or JSContact mapping is lossy | Medium | High (O1, O2) | Spike C4.0 first (batch L1) before the mirror; CardDAV parcel C4.5 as fallback |
| R2 | Decoupling from Supabase touches 20 files and RLS-based logic (merge, search, views, activity) with silent behavior loss | High | Medium | Port parcel by parcel with the upstream tests as regression oracle; FakeRest adapter tests kept; no test weakened |
| R3 | Metadata-driven UI (custom fields, grid, hot config) is the largest unknown: upstream forms are hand-written components | High | High (O5, O7) | Size L parcels, deliver pipelines before the grid, accept a reduced first version (text/number/date/select/boolean field types only) |
| R4 | Single-writer SQLite and sync jobs contend | Low | Low | WAL, short transactions, sync in the same process queue |
| R5 | AI-operated write API without human confirmation can damage data | Medium | High | Scoped tokens (read vs write), audit log of every mutation, backup before deploy, restore test |
| R6 | Upstream drift: no easy merge of future Atomic CRM releases | Certain | Low | Accepted; upstream is a source of ideas only after this fork diverges, tracked in `UPSTREAM.md` |

## 8. Security review (including upstream provenance)

- Read for this PRD: root `AGENTS.md`, `CLAUDE.md`, `.claude/rules/*`, `package.json`, `harness.config.json`, `LICENSE.md`, directory listings of `src/` and `supabase/`, `admin.tsx`, `getFaviconUrl.ts`, header of `supabase/functions/mcp/index.ts`, the first lines of `.github/workflows/check.yml`. Not read line by line: the rest of the 48k lines.
- Provenance: fork of marmelab/atomic-crm, MIT, copyright "2024-present, Francois Zaninotto, Marmelab", pinned commit above. Obligation: keep `LICENSE.md` and the copyright notice in all copies or substantial portions (parcel F1.1 adds `NOTICE` and `UPSTREAM.md`). The fork was decided by the owner, so the "no direct install" rule of the marketplace does not apply to the upstream tree itself; it still applies to every other repository.
- Taken from upstream: the whole tree, as the base. Taken as idea only: nothing else. No other external repository is used.
- Upstream executable surface to review before anyone enables it: `.claude/hooks/*.mjs`, `.claude/settings.json`, `.husky/`, `.github/workflows/*`, `scripts/*`. Parcel F1.1 includes a review of these and removes what is not needed. Until then, run no upstream hook or script blindly.
- Injection scan: no instruction aimed at an agent was found in the files read, beyond the repo's own legitimate agent rules. Result for the unread files: not checked.
- Existing outbound calls: the three listed in 1.2, all removed by F1.2; the `mcp` edge function (SQL from the model) is deleted, not ported.
- Network egress added by this project: one, `https://mail.cosmohpi.com` (Stalwart JMAP). Declared in config; everything else blocked by a startup allowlist and verified by a test (C4.6, O8).
- Secrets: Stalwart API key and session secret only in Dokploy environment variables; never in the repo, the SQLite file, logs or URLs; a test greps logs and API responses for the key.
- Auth threats covered: brute force (lockout, rate limit), session theft (HttpOnly/SameSite, short idle timeout), CSRF (SameSite plus token on mutating routes), token leakage (hash at rest, shown once), SSRF (no user-supplied URL is fetched by the server).
- Security triggers (`.claude/rules/security-triggers.md`): every parcel in the Server, Auth and Stalwart domains must get a security review; flagged in the parcel table.
- Rule conflicts noted: `.claude/rules/git-policy.md` says agents never push; this cadrage was pushed on the owner's explicit instruction. The harness rules mention Supabase and must be rewritten (parcel F1.3).

## 9. Definition of done
A parcel is done when: its acceptance test passes in CI; typecheck, lint (0 warnings) and unit tests are green; no test removed or weakened; docs updated in English; security review section present in the PR when the parcel touches a trigger area; PR targets `dev`, up to date with `origin/dev`.
The project is done when: O1 to O11 are verified on the deployed instance; a restore from backup has been rehearsed; Sluice calls the API with a scoped token; the owner has validated 20 sampled contacts against Stalwart; `grep -ri supabase` is clean.

## 10. Effort (honest estimate)
46 parcels: 17 S, 20 M, 9 L (details in `docs/MISSION.md`). Using 0.5 / 1.5 / 3.5 agent-days with review and CI loops: about 70 agent-days, about 65 without the two conditional parcels. Range 50 to 95. With three parallel sessions and operator waiting time: 4 to 6 weeks of calendar time. The largest uncertainty is the metadata-driven UI (R3) and the Stalwart contact mapping (R1). Operator parcels total about 3 to 4 hours of owner time.

## 11. Open questions for the owner
- Q1: Login: local password + TOTP now (recommended: the CRM works if Stalwart is down), or Stalwart OAuth like Atomail?
- Q2: When the AI deletes a contact, delete it in Stalwart too, or only unlink it in the CRM?
- Q3: Keep deals, companies and tasks as in upstream, or start with contacts and pipeline only?
