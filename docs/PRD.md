# PRD: Internal CRM (fork of Atomic CRM)

Status: owner decisions applied, ready for validation. Date: 2026-11-29. Upstream: marmelab/atomic-crm, MIT, pinned at commit `bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf`. **Amended 2026-11-29: see section 12; where section 12 and sections 1 to 11 disagree, section 12 wins.**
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
| O7 **presentation SUPERSEDED 2026-11-30 (section 13)** | Spreadsheet and Kanban | Contacts/companies list can be shown as an editable grid (inline edit, column chooser, saved view); deals shown as Kanban whose columns come from the pipeline definition in the database. |
| O8 | Zero telemetry, closed egress | An automated test records outbound hosts during the e2e run: only the configured Stalwart host appears. Both Marmelab beacons and `favicon.show`/`gravatar.com` calls are gone. |
| O9 | Login delegated to Stalwart | The only way to open a UI session is the Stalwart OIDC flow; after the flow the CRM checks that the identity is the admin account (accountId `g`, admin@cosmohpi.com) and rejects any other identity; then it sets a session cookie. The CRM stores no password and no TOTP secret. Machine access uses separate API tokens (scoped, hashed at rest, revocable). |
| O10 | Deployable | `docker compose up` on a clean host serves the app behind Traefik labels; `/healthz` returns 200; Dokploy deploys from branch `dev`. **SUPERSEDED 2026-11-30: Dokploy deploys from branch `main` only (section 13).** |
| ~~O11~~ | ~~Rebranded~~ | ~~Name, logo, favicon, title replaced; no "Atomic CRM" string in the UI (license and provenance files excepted).~~ **Replaced 2026-12-02: nom affiché COSMO CRM (capitales), logo Cosmo (section 13, E20).** |
| O12 | Auditable contact deletion | Deleting a contact in the CRM deletes it in Stalwart. Before the Stalwart destroy call, an audit entry (contact id plus contact snapshot) is written; if that write fails, no destroy call is issued (test with a failing audit store). |

## 3. Scope

### In scope
- Node 22+ TypeScript backend (`server/`) with SQLite (WAL), OIDC login, API tokens, REST API, OpenAPI document.
- Stalwart JMAP Contacts client (`ContactCard`, `AddressBook`), mirror, write-through, reconciliation, JSContact mapping.
- Replacement of the Supabase data and auth providers; removal of Supabase code and dependencies.
- Metadata-driven fields, pipelines and views; spreadsheet view (look **SUPERSEDED 2026-11-30**: see section 13).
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
- Mobile-specific UI beyond what upstream already gives. **SUPERSEDED 2026-11-30: one responsive shell serves the same routes on desktop and phone (section 13).**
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

## 12. Amendment 2026-11-29

Status: final owner decisions, proposed for validation. Parcels are in `docs/MISSION.md`, section "Amendment 2026-11-29". Roles used: product director (scope, objectives, decisions) and solutions architect (views, ADRs, risks). Atomail documents read for the reuse: `docs/PRD.md` and `docs/MISSION.md` of theConnectiver/Atomail at commit `daaffef12b44e051f9f586d469d08f7f6ebcc590` (branch `claude/a-login-stalwart`; `main` holds only the initial commit).

### 12.1 What changes

Sections 1 to 11 describe a single-user CRM with public OIDC login. This amendment turns the CRM into the one application of the owner's platform: five modules, several Stalwart accounts, an own login page, and a Stalwart that is no longer reachable on the web. Superseded items:

| Item | State |
|---|---|
| ADR-006 (public OIDC login) | Superseded by ADR-010 (file `adr/ADR-010-internal-auth-admin-key.md`) |
| Objective O9 (login only through Stalwart OIDC, admin account only) | Replaced by O14 and O15 |
| Objective O8 (only the Stalwart host appears in egress) | Narrowed: only the internal Stalwart address from configuration; no public `mail.cosmohpi.com` call |
| Out of scope "Atomail integration", "Multi-user, roles, invitations", "CardDAV", "email sending" | Moved into scope (12.3) |
| Forbidden "Reusing one credential for two purposes" | Kept and extended: admin key, user session, Sluice token, app passwords are four distinct credentials |
| Parcels A1 (OIDC login), the login part of U1, the OIDC client part of OP2, OP1 (contacts-only service token) | Obsolete, see MISSION |

### 12.2 Final owner decisions

| # | Decision | Detail |
|---|---|---|
| D1 | Atomail is merged into the CRM | One application, five modules: CRM, Mail, Calendar, Contacts, Administration (Stalwart: domains, accounts, DKIM, queues, logs, reports; super-admin only). The Atomail repository is frozen. Its bricks (typed `stalwart-client`, screens) are ported by rewrite with cited provenance. |
| D2 | Several users | Stalwart accounts: admin@cosmohpi.com (super-admin, "god mode": sees every mailbox, calendar and the Administration module); e.v@mail.theconnective.fr (CRO); e.m@mail.freshstartnettoyage.com. The last two already exist in Stalwart (created 2026-11-29, no password); parcel AD3 adopts them (CRM `users` rows and roles, address book sharing) and the super-admin sets their passwords in Administration; OP8 tests their login. No account creation from the login page; the super-admin creates accounts in Administration. |
| D3 | Own login, internal check | CRM login page (email, password, TOTP if enabled). The CRM server verifies credentials with Stalwart on the server's internal network, never through a public Stalwart URL. The Stalwart web interface (`/login`, `/admin`, `/account`) and the public OIDC flow are closed on the Internet in Traefik. The CRM uses an administration key (outside the repository) and enforces rights itself. Replaces ADR-006 (ADR-010). |
| D4 | Ownership | Every prospect, contact, company and deal has an owner (user) and/or an organization. Contacts are common to everyone, each attached to an organization. Default visibility: everyone sees everything, owner shown and filterable. This default can be changed later. |
| D5 | Contacts in a shared address book | Contacts live in a Stalwart address book shared with the accounts. The Contacts module and the CRM read the same data; no duplication. |
| D6 | Appointments | Created in the CRM, written through JMAP Calendars into the organizer's calendar with invited participants (internal and external). Stalwart distributes the invitations (iTIP). |
| D7 | Phones | Calendar and contacts through CalDAV/CardDAV; the DAV paths and `/.well-known/caldav|carddav` are served under `crm.cosmohpi.com` (Traefik routes only these paths to Stalwart). Mail through IMAP/SMTP (non-HTTP, host `mail.cosmohpi.com`). Per-device app passwords, revocable from the CRM. Google Calendar: read-only subscription only (a Google limit). |

### 12.3 Scope after the amendment

In scope, added: the four new modules (Mail, Calendar, Contacts views, Administration), users and roles, ownership, the Stalwart administration client, app passwords, DAV exposure, read-only ICS feed for Google, multi-user e2e.
Still out of scope: Stalwart Enterprise features, S/MIME and PGP, native mobile apps, ActiveSync (only if Stalwart serves it and the owner asks later), mail filters and vacation editor (Sieve) in this amendment **(SUPERSEDED 2026-11-30: in scope, section 13)**, real-time mail push (polling at open and on refresh first), Apple `.mobileconfig` profile (a guide is delivered instead), antispam and system settings screens (deferred parcel AD7 **SUPERSEDED 2026-11-30: in scope, section 13**).
Forbidden, added: any public URL of Stalwart used by the CRM; the administration key in the browser, the SQLite file or logs; the CRM storing a user password; copying Atomail or any other repository without pinned commit, line-by-line review, licence check and cited provenance.

### 12.4 Objectives (new)

| ID | Objective | Acceptance criterion |
|---|---|---|
| O13 | One application, five modules | A user sees CRM, Mail, Calendar, Contacts; only the super-admin also sees Administration. A non-super-admin call to any `/api/admin/*` route returns 403 (test). |
| O14 | Own login, Stalwart closed | Login works on the CRM page for each of the three accounts (TOTP included when enabled). From the Internet, `https://mail.cosmohpi.com/login`, `/admin`, `/account` and the OIDC authorization endpoints are not served (checked by the operator, OP8). No CRM request goes to a public Stalwart URL (egress test). |
| O15 | CRM-side authorization | Test matrix: user A cannot read, list or send as user B on any mail, calendar or contact route (403); the super-admin can reach every mailbox and calendar; any request without a session returns 401. |
| O16 | Ownership | Every prospect, contact, company and deal has `owner_id` and/or `organization_id`; the list filters on owner and organization; the owner is displayed; the default view shows all records. Existing rows are assigned to the super-admin by migration. |
| O17 | One contact store | Contacts live in the shared address book; the Contacts module and the CRM contact screens show the same card; an edit in one appears in the other within 60 s (extends O2). After the C2 mirror migration the count equals the shared book total and no card exists twice. |
| O18 | Appointments with invitations | An appointment created in the CRM exists in the organizer's Stalwart calendar with its participants; an internal participant receives an invitation in their mailbox; an external participant receives an iTIP mail (live recette on test accounts, OP8). |
| O19 | Phones | An iPhone and an Android client sync calendar and contacts with an app password over `crm.cosmohpi.com`, and send and receive mail over IMAP/SMTP on `mail.cosmohpi.com`. Revoking the app password in the CRM stops the next sync. |
| O20 | AI parity for the new modules | Every action of Mail, Calendar, Contacts and Administration has an OpenAPI route (extends O6; the contract test also fails when a screen action has no route). |

### 12.5 Architecture

```
Browser --HTTPS--> Traefik --> CRM (UI + API + SQLite)
                                  |  internal network only (admin key, internal URL)
                                  v
Phones --HTTPS crm.cosmohpi.com/dav, /.well-known/caldav|carddav--> Traefik --> Stalwart
Phones --IMAP/SMTP mail.cosmohpi.com (non-HTTP) -----------------------------> Stalwart
Internet: Stalwart /login, /admin, /account, OIDC: closed
```

| ADR | Decision | Alternatives | Negative consequence |
|---|---|---|---|
| 010 | Internal credential check, administration key, CRM enforces authorization (file `adr/ADR-010-...md`) | Public OIDC (ADR-006), proxy authentication, local passwords | CRM is the single enforcement point; powerful admin key; login still depends on Stalwart |
| 011 | One application and one repository; Atomail frozen; bricks ported by rewrite with provenance (table only) | Two applications linked by API; keep Atomail alive | CRM codebase grows (modules); the port costs more than a copy but respects the provenance rule |
| 012 | Contacts stored in a Stalwart address book shared with the accounts; the C2 mirror stays as cache and CRM-data index, with `stalwart_id` plus address book id (table only; amends ADR-004, whose write-through and audited delete stay) | Per-user books copied by the CRM; contacts in the CRM database | Sharing rights must be granted at account creation; per-card rights are only as fine as Stalwart sharing allows (ownership is a CRM field, not a Stalwart right) |
| 013 | Appointments written through JMAP Calendars into the organizer's calendar; invitations left to Stalwart (iTIP); the CRM keeps only a link (event uid, contact, deal) (table only) | CRM sends its own invitation mails; CalDAV writes | JMAP Calendars rests on an IETF draft (risk R10); fallback CalDAV |
| 014 | Phone sync through Stalwart CalDAV/CardDAV, exposed under the CRM host by a Traefik route limited to DAV paths; app passwords created through the administration API, never stored by the CRM (table only) | DAV proxy inside the CRM; separate DAV host | Stalwart may emit absolute links with its own host name (risk R11); the route is a public surface to watch |

Roles: `super-admin` (all data, Administration, all mailboxes and calendars), `user` (own mailbox, own calendar, shared contacts and companies and deals with default visibility "everyone"). A `users` table keyed by the Stalwart account id holds the role and display data. More roles can be added later; none is added now (no guard-rail beyond what the owner decided).

### 12.6 Risks (added; R6 changes)

| ID | Risk | Likelihood | Impact | Action |
|---|---|---|---|---|
| R6 (changed) | Login depends on Stalwart and now also on the internal credential check method | Low | Medium | Stated in ADR-010; spike V1 section A decides the method; fallback TOTP in the CRM |
| R8 | The admin key reaches every mailbox: an authorization bug in the CRM exposes everything | Medium | High | One global deny-by-default guard (A3) with an explicit allowlist (login, healthz) and a route-registry test that fails if a route escapes it; A3 lands before any module that reads Stalwart data per account; the Stalwart client (K1) never exports the raw key, only `stalwartAs(actor)` for an already authorized actor; test matrix O15, key outside the repository, never in logs, responses or SQLite (tests), security review on every mail, calendar and admin parcel |
| R9 | Stalwart may not verify a TOTP account through Basic auth, and a server-side call for another account may need sharing rights (no `impersonate` with an API key) | Medium | High | One spike V1 (two sections: login, then access, calendars and DAV) before any module; fallbacks named in ADR-010 |
| R10 | JMAP Calendars rests on an IETF draft; the iTIP behavior with external guests is unproven | Medium | Medium | Spike V1 section B checks create-with-participants and delivery; fallback CalDAV with a typed wrapper |
| R11 | DAV under `crm.cosmohpi.com`: Stalwart may emit links with its own host name or refuse a foreign Host header | Medium | Medium | Spike V1 section B checks it; fallback: DAV on a dedicated host name |
| R12 | Scope growth: 24 counted parcels in the amended plan (21 agent, 3 operator) plus 4 unscheduled, mail composer and calendar views are large | High | Medium | Merged parcels are larger (6 L); four parcels (R3, AD4, AD7, CT2) are deferred or conditional; modules ship in order so the CRM stays usable at every step |

### 12.7 Security review (provenance)

- Read: `docs/PRD.md`, `docs/MISSION.md`, `adr/ADR-006-oidc-login.md`, `docs/OPERATIONS.md` (OIDC variables), and for Atomail, `docs/PRD.md`, `docs/MISSION.md` and the file list of `packages/stalwart-client` and `apps/web` at the commit above. The source of Atomail was not read line by line.
- Taken from Atomail as idea or as design: module list, screen list, parcel structure, the typed Stalwart client approach (types generated from the JSON schema the server publishes), the order mail > calendar > contacts. Code will be taken only by rewrite or, when copied, under a pinned commit with line-by-line review and the licence checked (same owner; the licence must be recorded in `docs/provenance.md` by parcel F3, which creates the file, and K1, which adds its entry, before any copy).
- Injection scan: no instruction aimed at an agent found in the files read; the Atomail documents are treated as data.
- Network egress after the amendment: the CRM calls only the internal Stalwart address (configuration); the DAV and `.well-known` paths are inbound routes, not egress. Removed: the public OIDC calls to `mail.cosmohpi.com`.
- Secrets: the administration key and the session secret live only in Dokploy; app password secrets are shown once and held by Stalwart only; a test greps logs and responses for each.
- Credential separation: four credentials (user session, administration key, Sluice token, app passwords); a test proves none is accepted in place of another.
- Auth threats covered: brute force on login (rate limit per account and per address), session theft (HttpOnly, SameSite, idle timeout), CSRF on mutations, privilege escalation between users (A3 matrix and route-registry test), super-admin takeover (Administration routes guarded server-side, not by hidden menus), SSRF (no user-supplied URL is fetched), HTML mail attacks (sanitizing, no remote images by default, parcel ML3), exposed public DAV path (Traefik route limited to the listed paths, tested).

### 12.8 Default decisions (modifiable by the owner)

- Visibility: everyone sees everything; owner displayed and filterable. A per-owner restriction can be added later without a schema change.
- Contacts without an organization are allowed only as drafts; the contact form asks for one.
- Deleting a Stalwart account from Administration is audited like a contact deletion (entry with snapshot first); no extra confirmation screen.

### 12.9 Effort (honest estimate)

Review of 2026-11-29 merged parcels: 24 counted parcels, 21 agent parcels (2 S, 13 M, 6 L) and 3 operator parcels (1 S, 2 M), plus 4 outside the count and not scheduled: R3 (conditional, TOTP in the CRM), AD4 (advanced administration: aliases, queues, logs, reports, dashboard), AD7 (antispam and system settings) and CT2 (books and vCard). Agent effort at 0.5 / 1.5 / 3.5 days: about 41.5 agent-days for the counted parcels, 49.5 if the four extras are built. Range 32 to 63 for the counted parcels; the widest uncertainty is the single spike V1, then JMAP Calendars and the mail composer. Operator time about 5 to 6 hours. Batches: L7 OP4, V1; L8 K1, F3; L9 R1, C4; L10 A3, R2, P1; L11 AD1, CT1, ML1, CA1, AP1; L12 AD3, ML2, CA2, CA4, OP5; L13 ML3, ML5, CA6; L14 U8; L15 OP8. Critical path (V1, K1, R1, A3, ML1, ML2, ML5, U8): about 20 agent-days, longer than the earlier 15 to 16 because the merged parcels are bigger; with three parallel sessions, CI, review and owner waits: 7 to 10 weeks calendar. This comes on top of the original 49 days (already partly delivered: S1-S5, A1-A2, C1-C2, D1-D2, U1).

### 12.10 Definition of done (added)

The amendment is done when O13 to O20 are verified on the deployed instance; the three accounts have logged in on the CRM page; the Stalwart web paths are closed on the Internet (checked from outside); one appointment with an internal and an external guest was delivered; one phone synced calendar and contacts; the old OIDC code, variables and client are removed; `docs/provenance.md` lists every Atomail brick ported.

## 13. Amendment 2026-11-30

Status: final owner decisions of 2026-11-30, frozen here before any code. Parcels are in `docs/MISSION.md`, section "Amendment 2026-11-30". The visual specification is `docs/design/ui-spec.md`. Roles used: product director (scope, objectives, decisions) and solutions architect (views, ADRs, risks). Reference read: the owner-approved Atomail mockup (Claude design canvas, 8 screens), a UI audit of production `dev` at commit b4d20c5 (screens, console and network logs at 1440 and 390 px, French and English locales), and a CI framing note of 2026-11-30.

### 13.1 What changes

The interface inherited from Atomic CRM is rejected as a whole and rebuilt on the Atomail mockup. The CI is redesigned and the deployment source changes. The stack stays (React, ra-core, shadcn-admin-kit, Tailwind): the rebuild is of the interface, not of the framework (the out-of-scope item "Replacing shadcn-admin-kit/`ra-core` with another UI stack" stays). Superseded items:

| Item | State |
|---|---|
| O7 (presentation of the editable grid and of the Kanban) | The look is superseded by the Atomail language (`docs/design/ui-spec.md`). The behaviours stay: inline edit, column chooser, saved views, Kanban columns from the pipeline definition. Rebuilt by UX-CRMContacts, UX-Companies and UX-Deals |
| O10 "Dokploy deploys from branch `dev`" | Replaced by O25: production deploys from `main` only |
| Out of scope "Mobile-specific UI beyond what upstream already gives" | Replaced: one responsive shell, same routes on desktop and phone (O21) |
| Out of scope (12.3) "mail filters and vacation editor (Sieve)" | Moved into scope: Réglages delivers signature, auto-reply and Sieve filters with real server functions |
| Deferred AD7 (antispam and system settings) and AD4 (advanced administration) | Un-deferred and scheduled: the screens "Antispam et système" and "Domaines et comptes" need them |
| Atomic CRM screens (dashboard stepper, users page, import and release-notes pages, Supabase sign-up, forgot-password and OAuth-consent pages) | Removed or rebuilt; see MISSION. The tags page is rebuilt (E14), not removed |
| Mockup lines "Connecté avec Pocket ID" and "Passkeys Pocket ID" | Not applied: login stays Stalwart (D3, ADR-010) |
| CI regime "Haiku test session is the merge gate" (repository rule of 2026-11-09) | Replaced by 13.2: CircleCI and GitHub Actions lanes; Haiku sessions are the fallback |

### 13.2 Final owner decisions (2026-11-30)

| # | Decision | Detail |
|---|---|---|
| E1 | Rebuild the whole interface | Every screen is rebuilt on the Atomail mockup; screens the mockup lacks (login, home, contact records, companies, deals, tasks, notes, import, not-found) are derived in the same visual language |
| E2 | Brand shown in the app | "Cosmo" |
| E3 | Login | Stalwart (email, password, 6-digit code) from the CRM page only; no Pocket ID, no passkeys; the mockup is adapted |
| E4 | Mockup screens without a server API | Antispam and system, AI access, and Settings (signature, Sieve filters) are delivered with their real server functions; nothing fake is shown |
| E5 | Navigation | Companies, Deals and Tasks sit in a "CRM" sidebar group next to Messaging, Server and Tools |
| E6 | Acceptance of every UI parcel | Screenshots at 1440 and 390 px match the mockup and the spec; all text in French; one surface; keyboard focus shown on the control only, no outline on large containers (amended 2026-12-02, 13.11); existing behaviour tests stay green; the screenshots are compared before merge |
| E7 | P0 breakages fixed first (lot L0) | `/sales` answers 400 (alias to users, then the route is removed), the `/#/configuration` route answers 404 in the UI and the `/api/configuration/1` call answers 400 on the server (the app starts on its defaults), English by default (default locale becomes French), mobile routes missing, toasts blocked by the CSP |
| E8 | CI lanes | CircleCI is the light lane (lint, types, unit, build, server); GitHub Actions is the heavy lane, on demand (Docker, e2e) |
| E9 | CI target | The CI tests `dev` (it runs on `dev`: pushes to `dev` and pull requests into `dev`) |
| E10 | CI scope | The CI tests only the files modified and nothing else (affected-files scoping) |
| E11 | CI fallback | Haiku 5.5 test sessions are the fallback when CI minutes or credits run out. The earlier plan "20 pull requests of proof, then switch the gate" is dropped |
| E12 | Deployment | Production deploys from `main` only. The Dokploy branch was switched from `dev` to `main` on 2026-11-30 at 16:36 UTC; before that, every merge into `dev` deployed automatically |
| E13 | CI scope, exact rule (detail of E10, decided 2026-11-30) | The CI runs the modified test files plus the tests that import a modified source file, never the whole suite. A lockfile or configuration change runs the typecheck and the build only |
| E14 | Tags page (decided 2026-11-30) | The Tags page is rebuilt on the Atomail language, not removed (parcel UX-Tags). Only the `/sales` route is removed |
| E15 | Owner of tasks (decided 2026-12-01) | Decision D4 extended to tasks: each task has an owner (`owner_id`, defaulting to the current user, existing tasks filled for the super-admin); the "mes tâches" filter and the home page "mes prochaines tâches" use it; the writing of `sales_id` as an e-mail is corrected (parcels SV-TaskOwner, UX-Tasks) |
| E16 | Several sessions per user (decided 2026-12-01) | Allowed (phone and computer): `onePerUser` is removed, with a reasonable cap on sessions per user and revocation from Réglages > Sessions (parcel SV-MultiSession) |
| E17 | Legacy CRM settings (decided 2026-12-01) | The old CRM settings are deleted: `SettingsPage.tsx` (not routed, saves nothing) and the dead code listed in the follow-up, each only when it has no remaining use (parcel CLEAN-Legacy) |
| E18 | Editable contacts grid (decided 2026-12-01) | The editable grid (inline edit, column choice and order, saved views on the existing `views` server routes) did not exist in `src/`; it is built as its own parcel UX-ContactsGrid, with the U6 behaviour |
| E19 | Batch order (decided 2026-12-01) | Batch L21 is postponed until the weekly quota reset (2026-12-07 04:00 UTC). SV-TaskOwner, SV-MultiSession, CLEAN-Legacy and UX-ContactsGrid join L21; UX-Tasks moves to L21b, after SV-TaskOwner; L22 is unchanged |
| E20 | Amendment 2026-12-02 (owner decision) | Nom affiché COSMO CRM (capitales), logo Cosmo (CosmoGo avatar mark, favicon and PWA icons included). Replaces O11 (which forbade the string "Atomic CRM") and the brand "Cosmo" alone of E2 and UL0-2. No other change to the plan |
| E21 | Amendement 2026-12-02 (décision du propriétaire) : actions en boutons icône avec infobulle, 1 action = 1 icône unique | Every action button is an icon alone, never text: one action, one button, one icon, and two actions never share an icon (the same action keeps its icon on every screen). The name is the tooltip (hover, keyboard focus, long press on a touch screen) and the accessible name. Targets stay 44 px below 768 px. Text stays only for what is not an action (titles, navigation entries, tabs). One registry, `src/components/atomic-crm/misc/actionIcons.ts`, and one component, `IconAction`; a test fails on a duplicate icon. Parcel UX-IconActions-1: Courrier, Agenda, top bar and account menu, Home. The other screens follow in a second parcel |

### 13.3 Objectives (new)

| ID | Objective | Acceptance criterion |
|---|---|---|
| O21 | One shell, every route on every screen size | Every route listed in `docs/design/ui-spec.md` opens at 1440 and 390 px; none shows "Page manquante"; the mobile shell serves the same routes as desktop (test: route list walked at both sizes) |
| O22 | French only | The default locale is `fr` whatever the browser language (test with an en-US browser context); a scan of the rendered text of every screen finds no English string from the hard-coded list (for example "No results found.", "Toggle theme", "File *") |
| O23 | No error on load | On every route, a browser run records zero HTTP 4xx or 5xx on load, zero console error and zero CSP violation (toasts included) |
| O24 | Visual conformity | For every UI parcel, screenshots at 1440 and 390 px are attached to the pull request and match the mockup or the spec; no nested frame; no focus outline on a large container, keyboard focus shown on the control (a test asserts it; amended 2026-12-02, 13.11) |
| O25 | Deployment from `main` only | The Dokploy application tracks `main`; a merge into `dev` deploys nothing; promotion `dev` to `main` is done by the principal orchestrator with a database backup before each production deploy (`docs/OPERATIONS.md`) |
| O26 | Scoped light gate | A pull request into `dev` and a push to `dev` run the CircleCI light gate on the modified test files and the tests that import a modified source file, never the whole suite (E13); a lockfile or configuration change runs typecheck and build only; a deliberately red change turns it red; a change that touches one module runs no test of an unrelated module (test of the scoping script) |
| O27 | Heavy lane on demand | The GitHub Actions heavy workflow runs only by manual dispatch, with a zone input, a timeout of 30 minutes or less, pinned actions and read-only permissions |

### 13.4 Scope after the amendment

In scope, added: the UI rebuild (shell, tokens, language, 16 screen parcels, final recette), the server functions behind Antispam et système, Domaines et comptes (aliases, lists, queues, DNS records, reports), Accès IA (keys, action log, rights per domain) and Réglages (signature, auto-reply, Sieve filters, sessions), the CircleCI light lane, the scoped heavy GitHub lane, the Haiku fallback, deployment from `main`.
Still out of scope: passkeys, Pocket ID, a second UI stack, CT2 (books and vCard import) unless the owner asks, Stalwart Enterprise features.
Forbidden, added: copying the mockup HTML into the repository; a control, tab or table that the server cannot serve (nothing fake); `pull_request_target`; a secret in the CI configuration; a test removed or weakened to pass the scoped gate; a force-push.

### 13.5 Architecture

| ADR | Decision | Alternatives | Negative consequence |
|---|---|---|---|
| 015 | UI rebuilt on the Atomail language; one shell for desktop and phone; tokens in `src/index.css`; one catalogue file per screen merged by the language parcel (file `adr/ADR-015-ui-rebuild-atomail.md`) | Restyle Atomic CRM in place; a second front end | Every screen is touched, so the risk is regressions in behaviour: covered by keeping existing behaviour tests green and by the final recette |
| 016 | CI lanes (CircleCI light and scoped, GitHub Actions heavy on demand), Haiku fallback, deployment from `main` only (file `adr/ADR-016-ci-lanes-and-main-deploy.md`) | All on CircleCI; all on GitHub Actions; keep the Haiku session as the only gate | Scoping to modified files can miss a regression in an untouched module (R16); the heavy lane runs only when asked |

### 13.6 Risks (added)

| ID | Risk | Likelihood | Impact | Action |
|---|---|---|---|---|
| R13 | The mockup is incomplete as a source: its renders show placeholders, and eight screens do not cover the CRM | High | Medium | `docs/design/ui-spec.md` is the contract; derived screens follow it; screenshots are compared by the orchestrator before merge |
| R14 | Antispam et système, AI access and Settings need Stalwart functions that may not be exposed by the Community edition or the internal URL (Sieve, reports, certificates, backups) | Medium | Medium | Each server parcel starts with a fixture round trip per function; a function Stalwart does not serve is reported to the owner and its control is not drawn |
| R15 | CircleCI credits or GitHub minutes run out | Medium | Low | E11: Haiku 5.5 session fallback, declared in the pull request |
| R16 | Scoping to modified files lets a regression in an untouched module through | Medium | Medium | Decisions E10 and E13 are the owner's; the heavy lane can run the full e2e on demand before a promotion to `main` |
| R17 | The rebuild breaks the e2e selectors of U8 and the route-registry tests | Medium | Medium | Existing behaviour tests stay green in every UI parcel (E6); U8 specs use roles and labels; the recette parcel UX-Acceptance reruns them |
| R18 | Parcels in flight touch the same files (shell, catalogues) | Medium | Medium | Disjoint file sets: only UL0-2 changes `root/CRM.tsx` and `layout/*`; only UL0-3 changes the i18n provider and the catalogues |

### 13.7 Security review (provenance)

- Read: the owner-approved Atomail mockup (design data only: styles, labels, structure), the UI audit of production `dev`, the CI framing note, `docs/PRD.md`, `docs/MISSION.md`, `docs/OPERATIONS.md`, `adr/ADR-014-dav-under-crm-host.md` (format).
- Taken: the design language as a written specification, the screen list, the French labels, the parcel structure. No code, no asset and no HTML of the mockup is copied.
- Injection scan: no instruction aimed at an agent found in the mockup source, the audit or the CI note; all treated as data.
- Network egress: none added. The CircleCI lane needs no secret and no context; fork pull requests do not run (setting off). Heavy lane: read-only permissions, pinned actions.
- Secrets: none in the repository; the CI configuration holds only non-secret fixtures; a test (CI3) fails if a fake secret is printed or sent.

### 13.8 Default decisions (modifiable by the owner)

- CRM contact records (list, show, edit, ownership) are reached from the Contacts entry of the Messaging group; unknown mail senders are a view of the same list (`/contacts?view=senders`).
- Books and vCard or CSV import in Contacts are drawn only once CT2 exists; until then no inert control is shown.
- "Passkeys" are dropped; the Sessions block of Réglages lists the CRM sessions of the signed-in user, with revoke.
- The GitHub `check` workflow no longer runs on every pull request: its root and server jobs move to CircleCI; GitHub keeps only the heavy lane.
- The production recette OP8 runs on the rebuilt interface, after the batch L22, as batch L23; its old L15 slot is superseded.
- The `/sales` route is removed (accounts are in Domaines et comptes); the Tags page is rebuilt (E14).

### 13.9 Effort (honest estimate)

30 agent parcels (14 S, 15 M, 1 L) and 2 operator parcels (S). Agent effort at 0.5 / 1.5 / 3.5 days: 7 + 22.5 + 3.5 = 33 agent-days; range 25 to 50 (-25% / +50%). The widest uncertainty is the set of Stalwart functions behind Antispam et système and Réglages (R14), then the Courrier and Agenda screens. Operator time about 2 hours (GitHub Actions diagnosis, CircleCI setup). Batches: L16 (UI L0 and CI L0), L17 (messaging screens and CI follow-up), L18 (server functions), L19 (server and tools screens), L20 (login, home, CRM records and companies), L21 (deals, tasks, tags, misc), L22 (recette), L23 (OP8, production recette). With three parallel sessions, review and CI waits: 4 to 6 weeks calendar.

### 13.10 Definition of done (added)

The amendment is done when O21 to O27 are verified on the deployed instance; every screen of `docs/design/ui-spec.md` is delivered with its server function; the screenshots of every UI parcel were compared before merge; the Dokploy application tracks `main`; the CircleCI gate and the heavy workflow have each run once on `dev`.

### 13.11 Amendment 2026-12-02: calm focus

Amendment 2026-12-02 (owner decision): no focus outline on large containers any more; keyboard focus visible only, on the control. Trigger: after one click in the mail list, the whole list column was framed by a thick blue outline.

- No focus outline or ring on a column, pane, list, table, grid, card, whole dialog, sidebar or reading area. Focusable-by-script lists (`tabIndex` -1 or 0) keep keyboard navigation and draw nothing on the container; the active row carries the mark.
- Keyboard focus (`:focus-visible`, never on a mouse click) stays on small controls only: field (its field box, one surface), button, link, checkbox, tab, active list row. One outline at a time, never a box inside a box.
- Supersedes the container-carried `:focus-within` outline of UA 3 (`docs/MISSION.md`), E6 and O24 above. Tests are rewritten to the new rule, none removed.

### 13.12 Amendment 2026-12-02: session length

2026-12-02 (owner decision): "the CRM logs me out all the time". The default session lifetime in code is now 30 days idle (`SESSION_IDLE_MINUTES` 43200) and 90 days absolute (`SESSION_MAX_HOURS` 2160), in `server/src/config.ts` and `compose.yml`. Production already sets these two variables.

## 14. Amendment 2026-12-02: Web Push notifications (P0)

Owner decision of 2026-12-02: approved new outbound traffic from the server to the Apple, Google, Mozilla and Microsoft push services.

### 14.1 Context

COSMO CRM is an installed PWA with no server-to-device channel: a new mail, an invitation, an event about to start or an overdue task is seen only when the app is opened. Facts at dev 746e313: no `PushManager`, `showNotification` or `Notification` in `src/`, `server/src/` or `public/`; the service worker is generated by `vite-plugin-pwa` (generateSW, `vite.config.ts:36-60`, no html precache); the server reads Stalwart through JMAP with no `Email/changes`, EventSource or JMAP push (`server/src/mail/jmap/email.ts`); the only periodic job is `setInterval().unref()` in `server/src/stalwart/sync.ts:75-78`; the egress guard `server/src/net/egress.ts:25-43` matches exact hostnames only; CSP `connect-src 'self'` (`server/src/security/headers.ts`) needs no change because sends are server side. Web Push (RFC 8030, 8291, 8292) works on iOS/iPadOS 16.4+ only for the app added to the Home Screen and only after a user gesture, and on Android and desktop browsers.

### 14.2 Objectives (acceptance)

- N1 A signed-in user enables notifications on a device in Réglages > Notifications; a test notification arrives within 10 s (Android Chrome, desktop; installed iPhone in the owner recette).
- N2 New mail in the user's own mailbox gives one notification within 90 s (poll every 60 s); body = sender and subject only; nothing for Junk, Trash, Sent or mail the user sent; a burst gives one "N new messages" notification.
- N3 Calendar: an invitation received notifies within 90 s; an event reminder fires at start minus 10 min, once per event and user, idempotent across restarts.
- N4 Overdue tasks: one daily digest at 08:00 Europe/Paris, only for tasks the user owns, none when nothing is overdue.
- N5 Each trigger can be turned off per user; the device switch is per device; a disabled trigger sends nothing.
- N6 A 404 or 410 from a push service deletes the subscription at once; 5 consecutive other failures delete it too.
- N7 No endpoint outside the allowed push hosts is stored or called (tests with `https://evil.example`, `http://`, an IP literal, `https://x.push.apple.com.evil.com`).
- N8 The VAPID private key never leaves the server host (env variable or `0600` file, see 14.8); it is in no repo file, log, API response, image layer, `config.js` or client bundle.

### 14.3 Scope

Included: subscription API, public key route, sender service, mail, calendar and task triggers, preferences, Réglages panel, service worker push and click handlers, French UI, tests, operator parcels. Excluded: badge counts, action buttons inside notifications, offline mode, shared mailboxes, SMS or e-mail fallback, per-folder rules. Forbidden: payload with message body, attachments or another user's content; VAPID private key in repo, client, logs or `config.js`; keyboard shortcuts; permission request outside a click; widening `EGRESS_ALLOWED_HOSTS`; html precache; text buttons.

### 14.4 Constraints

Fastify and SQLite only, no new service. Payload at most 1 KB `{title, body, url, tag}`, aes128gcm; TTL 3600 s (mail), 900 s (reminder), 86400 s (overdue); urgency high only for reminders; topic collapse keys. iOS: the service worker always shows a notification (`userVisibleOnly`). Sends: concurrency 4, timeout 10 s, no redirects, endpoint guard before every send. Rate limits: subscribe 10/h/user, test 5/h/user, 60 pushes/h/user. Env `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret, Dokploy only; superseded by 14.8), `VAPID_SUBJECT` (`mailto:` of a generic project address); when unset the feature is off with one log line and the public key route answers 404 (superseded by 14.8: keys come from the env pair or a server-generated `0600` file; feature on by default). Library: `web-push` (npm, exact pin, at least 1 day old per `.npmrc`), with an ADR; fallback if rejected in review: Node `crypto` implementation (size L).

### 14.5 Dependencies

`web-push`; `vite-plugin-pwa` in injectManifest mode with a new `src/sw.ts` keeping the current precache rules; Stalwart 1.2.1 `Email/changes` and `CalendarEvent/changes` (spike first; fallback: query by `receivedAt` cursor); HTTPS origin (prod has it).

### 14.6 Risks

R-P1 iOS needs the installed app and a gesture; a denied permission can only be undone in system settings (pre-prompt and install hint). R-P2 polling load on Stalwart: poll only users with an active subscription and an enabled trigger. R-P3 SSRF through the endpoint: suffix host guard, https, port 443, no IP literal, no redirect. R-P4 key rotation invalidates subscriptions: clients resubscribe when the public key changes (documented). R-P5 duplicates or misses on restart: cursor and sent-ledger tables. R-P6 supply chain of the library: exact pin, lockfile, transitive review. R-P7 privacy: sender and subject cross the push services encrypted; stated in the Réglages text.

### 14.7 Definition of done

All parcel acceptance tests green; `[SEC]` reviews signed on PUSH-2 and PUSH-3; ADR merged; `docs/OPERATIONS.md` env table updated; recette on an installed iPhone, Android and desktop signed by the owner; `git grep` and image layers free of the private key.


### 14.8 Amendment 2026-12-03: server-generated VAPID keys

Facts: generating the VAPID pair by hand requires an operator to handle the private key; the operator path (OP-PUSH1) is blocked: the orchestration session has no shell access to the host, and generating the pair elsewhere would put the private key in chat or tool logs.

Decision: like `SESSION_SECRET` (`docs/OPERATIONS.md`, "Session secret"), the VAPID variables become optional.

- When `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are both unset, the server reads or creates `vapid-keys.json` in the folder of `DATABASE_PATH` (mode `0600`, written via a temporary file then renamed into place). The private key is never logged; the log states only the path and that the public key is ready.
- When both env variables are set, they take priority and the file is ignored.
- When only one of the two env variables is set, startup fails with a clear error.
- `VAPID_SUBJECT` defaults to `mailto:` + `SUPER_ADMIN_EMAIL`.
- Web Push is therefore on by default.

Risks: the private key sits in the database volume, so it is in the same backups as the session secret; keep backups private. Rotating the key means deleting the file, which invalidates every existing subscription: browsers must re-subscribe, and the server prunes on 404 or 410.

Objective N8 is reworded: the private key never leaves the server host (env variable or `0600` file), and is never in the repo, chat, logs, API responses or `config.js`.

### 14.9 Amendment 2026-12-04: push hardening and Courrier labels probe

Context: review findings on PUSH-3 (the endpoint guard checks the hostname only, so a public-looking name that resolves to a private address is not refused, and the connection re-resolves DNS after the check) and on PUSH-KEYS (dead `!config.push` guards remain after the env pair became optional, and two concurrent first resolves can race on `vapid-keys.json`). Owner order of 2026-12-04: keep moving on the batch.

Objectives (acceptance):

- (a) A push send resolves the endpoint host and refuses private, loopback, link-local and multicast addresses (IPv4 and IPv6), and connects to the address it checked (no DNS rebinding). A public address sends normally.
- (b) The Notifications panel resyncs the device subscription when it opens: a browser subscription that the server does not know is re-posted; a server row whose browser subscription is gone is deleted. Opening the panel never asks for permission.
- (c) Dead `!config.push` guards are removed and `Config.push` is typed non-null. The VAPID key file is created race-free: the temporary file is linked to the final path, and EEXIST means another process won, so the process re-reads and verifies that file.
- (d) A spike documents what Stalwart 1.2.1 offers for Courrier labels (JMAP keywords and mailboxes) and masked addresses (aliases). It is the input to D32.

Scope excluded: any UI redesign (handled by the high-end amendment to come).

Definition of done: each parcel merged on `dev` after independent review and a fresh Haiku test (verdict VERT).

## 15. Amendment 2026-12-04: interconnected mail, agenda, contacts and CRM (INT)

**Context.** Owner report of 2026-12-04: "a meeting written in an e-mail is not automatically placed in the calendar; nothing is interconnected or detected automatically." Facts at dev 69209d91: the only mail-to-CRM link is "add sender to contacts" (`mail/reader/AddSenderToContacts.tsx`); an incoming `text/calendar` part shows only as a downloadable attachment (`server/src/mail/render/content.ts`); no code reads iMIP; Stalwart 1.2.1 did not add a received iMIP message to the calendar in spike V1 B(b) (cause untested with a real external sender); `appointments.contact_id` and `appointments.deal_id` exist but no screen sets or shows them; the reply route writes only the local copy through JMAP, which sends no scheduling message; global search covers CRM entities only; push links are generic (`/calendar`).

**Objectives (measurable).**

- I1: An iMIP `REQUEST` received from a verified sender shows an invitation card in the mail view within 1 s of opening, with Accepter, Peut-être, Refuser icons; one tap adds the event to the user's calendar and sends the `REPLY` to the organizer (INT-1 and INT-2; tested on 20 real-world `.ics` fixtures from Gmail, Outlook, Apple, Zoom, Teams, Calendly, OVH).
- I2: With the setting on (default on, decision D-I2), a verified `REQUEST` is inserted as tentative within 90 s without notifying the organizer; a higher `SEQUENCE` updates it; `CANCEL` cancels it; an unverified sender is never added automatically.
- I3: The mail view shows a correspondent panel (contact, company, open deals, open tasks, 5 last exchanges, next appointment) for each sender and recipient; a missing contact is created with one icon.
- I4: Free-text French appointments produce a suggestion card: precision of displayed cards at least 95 %, recall at least 85 % on explicit date-and-time sentences, exact time at least 95 % of correct cards, 0 cards on the 17 negatives of the corpus (`docs/spikes/int-detection-corpus.md`: rows 24, 26 and 31 to 45; recall denominator: 27 timed positives); held-out set of 100 sentences (INT-6) and 200 hand-labelled real mails, a measured gate of INT-16 because it needs owner data (D-I6).
- I5: One icon creates a task, a note or a deal from a mail (undo toast); dragging a mail onto an agenda day creates an event, onto a deal card links the mail.
- I6: The contact and company records show a timeline of mails, events, notes and tasks; the event editor links participants to contacts and an event to a deal; global search finds mails and events; push notifications open the exact message, event or task.
- I7: Zero new outbound connection from the server; every route is `own-account`; a user receives 404 for another user's message (test); audit rows exist for every CRM write and every automatic insertion.
- I8: All new screens in French only, zero text buttons, one registry icon per action (duplicate test green), 44 px targets and no horizontal scroll at 360, 390 and 430 px, no keyboard shortcut added; the existing Ctrl/Cmd+K shortcut is removed (INT-17).

**Scope in.** iMIP reader, answer with `REPLY`, automatic tentative insertion; correspondent panel; local French date detection (`chrono-node` plus guard layer); suggestion cards; drag a mail onto a day; mail to task, note, deal; mail links table; contact and company timeline; participants to contacts; event to deal; mail and event search; push deep links; spike on Stalwart iTIP behaviour; removal of the Ctrl/Cmd+K shortcut; e2e at three phone widths.

**Scope out.** LLM detection (D-I1); automatic reply or any reply without a user gesture; recurrence editing of foreign events beyond display and update by `SEQUENCE`; free-busy lookup and scheduling assistant; conferencing-link creation; copy of mail bodies into CRM notes; shared mailboxes; sending iMIP to external guests from CRM-created appointments (stays with ADR-013 and recipe OP8); keyboard shortcuts; read tracking; automatic contact capture from all mail.

**Constraints.** Stack unchanged (Fastify and SQLite, React, ra-core, Tailwind); server only (mail content never leaves the server except to the user's browser); no new outbound host (egress guard unchanged); one dependency at most (`chrono-node`, exact pin, at least 1 day old per `.npmrc`, ADR, `[SEC]` review); inbound `.ics` capped at 256 KB and 100 attendees; text analysis capped at 100 KB; every action is one registry icon with tooltip (E21), no new confirmation dialog (undo toast); mobile 360, 390 and 430 px with 44 px targets (O21, O24); French UI, English in committed files; the guard `own-account` on every route; new migrations `0024_mail_links.sql` and `0025_intake.sql` only.

**Dependencies.** Stalwart 1.2.1 behaviours to verify in INT-0 (inbound iMIP processing with a real external sender, attendee reply propagation by CalDAV `PUT`, `Authentication-Results` readable through JMAP, `uid` filter on `CalendarEvent/query`); `chrono-node` (ADR); existing: `appointments` table and routes, `AppointmentEditor`, `PendingInvitations`, mail poll cursor pattern of `push/triggers/mail.ts`, `@hello-pangea/dnd`, `IconAction` and `actionIcons`; an external test mailbox (D-I6, pending owner; also settles OP8).

**Risks.**

- R-I1 Stalwart does not accept what we write for the attendee copy, or sends an unwanted `REPLY` on automatic insertion. Likelihood Medium, impact High. Action: INT-0 before INT-2/3; fallback: JMAP `CalendarEvent/set` for the insertion (proven silent) and an explicit iMIP `REPLY` mail on user answer.
- R-I2 Organizer spoofing through forged iMIP. Medium, High. Action: sender equals organizer plus `Authentication-Results`; otherwise warn, never auto-add.
- R-I3 French false positives annoy users (cards on non-meetings). High, Medium. Action: precision-first guard layer, dismiss with logging, 95 % gate on a held-out corpus, per-user switch "Détecter les rendez-vous dans les courriers".
- R-I4 Background scan of every mailbox loads Stalwart (the push poll only covers users with a subscription, `push/triggers/shared.ts:17-35`). Medium, Medium. Action: cursor per user, 1 request per minute per account, backoff, measure on the real server before enabling by default.
- R-I5 Recurring or time-zoned foreign events mis-rendered. Medium, Medium. Action: reader maps `TZID` to IANA; recurrence shown as text and kept as received; no editing of foreign series.
- R-I6 Shared notes leak mail content. Low, High. Action: default note holds subject, date, sender and link only (D-I3).
- R-I7 File collisions between UI parcels on `MessageReader.tsx`, `ReaderActions.tsx`, `MailModule.tsx`. Medium, Low. Action: INT-2 creates the `ReaderCards` host; later parcels add one file and one registry line; the batch plan separates parcels that edit the same file, and shared registries take one appended line each (Domain 27 shared-file rule).
- R-I8 `chrono-node` maintenance stops or a release is compromised. Low, Medium. Action: exact pin, lockfile, `ignore-scripts` check, in-house fallback for the six main patterns.

**Definition of done.** Objectives I1 to I8 verified on the deployed instance with an external mailbox (or, until D-I6 is settled, with the fixtures and the documented gap); every parcel merged on `dev` after independent review and a fresh Haiku test (VERT); `[SEC]` reviews signed on INT-1, INT-2, INT-3, INT-4, INT-6, INT-9, INT-12, INT-14 (cross-user mail isolation included); ADR-018 for `chrono-node` merged; held-out corpus results attached to INT-6 and the 200-real-mail result to INT-16; screenshots at 360, 390 and 430 px attached to every UI parcel; `docs/OPERATIONS.md` updated (new setting, new poll, `mail_links`); decisions D-I1 to D-I6 recorded below.

**Objective to parcel mapping.**

| Objective | Parcels |
|---|---|
| I1 | INT-1, INT-2, INT-16 |
| I2 | INT-3 |
| I3 | INT-4, INT-5 |
| I4 | INT-6, INT-7, INT-16 |
| I5 | INT-8, INT-9, INT-10, INT-11 |
| I6 | INT-12, INT-13, INT-14, INT-15 |
| I7 | INT-1, INT-3, INT-4, INT-9, INT-12, INT-14 (own-account and isolation tests), INT-3 (egress and audit) |
| I8 | INT-2, INT-3, INT-5, INT-7 to INT-17 (every UI parcel), INT-17 (shortcut), INT-16 (three widths) |

### 15.1 Decisions (ORCHA, under the owner's standing autonomy order)

| ID | Question | Decision |
|---|---|---|
| D-I1 | LLM detection through an external service | No external LLM: mail content never leaves our server. Detection is local (`chrono-node` plus guard layer) |
| D-I2 | Automatic insertion of verified invitations | Verified invitations are auto-inserted as tentative by default; per-user switch in Réglages |
| D-I3 | Note created from a mail | The note holds subject, date, sender and link only; the body is not copied |
| D-I4 | `chrono-node` dependency | Accepted behind `adr/ADR-018-chrono-node.md`, exact pin, `[SEC]` review (INT-6) |
| D-I5 | iMIP `REPLY` | Sent to the organizer when the user answers an invitation |
| D-I6 | External test mailbox | Pending owner. INT-0 runs with what is available and documents the gap |

**Amended 2026-12-04 by section 17 (contact hub).** D-H5 amends D-I1 and the suggestion-only rule of objective I4: a detected appointment with an explicit date and time, in a mail from a known contact, is inserted automatically as tentative with an undo toast. D-H4 moves the triggers of INT-3 and INT-6 onto one shared per-user mail feed. INT-5 (correspondent panel) is dropped and INT-12 (timeline) is superseded by the hub; objectives I3 and I6 are met by the hub (section 17.4, mapping in 17.10).

Related finding: the Ctrl/Cmd+K shortcut in `search/GlobalSearchButton.tsx` contradicts the owner's no-shortcut rule. Parcel INT-17 removes the shortcut and its hint and keeps the search button (acceptance: pressing Ctrl/Cmd+K does nothing; the button still opens search; batch A).

## 16. Amendment 2026-12-04: high-end interface (UI)

Owner demand of 2026-12-04: a "masterpiece" interface, on every screen and every phone width. Plan: `docs/MISSION.md`, Domain 28 (batches L42 to L51). Section 15 (interconnection, INT) is a separate amendment; nothing here repeats its scope.

### 16.1 Context

Three audits of 2026-12-04, run on the real app (dev at b6963b94, light and dark, 1440, 430, 390 and 360 px, roles super-admin and user) produced 93 findings: shell, login, Réglages, Administration and System 35 (SH-01 to SH-35), Courrier and Agenda 36 (MA-*), CRM 22 (CR-01 to CR-22). Reference products: Linear and Stripe (density, states, motion), Apple (touch targets, sheets), Google Calendar (week grid, drag), Fastmail and Superhuman (mail list and reader), Attio and Pipedrive (contacts grid, views, deal board), taken without their keyboard shortcuts (forbidden here). What already meets the bar and stays untouched: the distinctive login identity, French everywhere, the COSMO CRM name, registry icons with names and tooltips, 0 horizontal overflow at 390 and 360 px, no console, CSP or 4xx and 5xx errors on normal routes, HTML mail sanitised in an isolated frame, mobile tables that become cards, the not-found page, safe areas and pull-to-refresh.

Main gaps (facts from the audits): Administration deletes accounts, domains, aliases, groups, lists and the queue at once with no toast and no Annuler (SH-01); mail delete has no Annuler (MA-10); no event is clickable or draggable in the Agenda, and at 1440 px Monday and Tuesday of the week are hidden under the gutter (MA-30 to MA-32); event creation uses a native `datetime-local` in US format (MA-37, CR-11); on a phone three stacked rows push content to y = 165 of 740 and a scrolling strip cuts the 4th entry (SH-04, MA-02); the Ctrl K hint and listener exist (INT-17); two accents (brand violet on login, blue ring in the app); dark popovers have no edge or shadow; native selects beside custom inputs; no skeletons and no retry on load errors; the contacts grid orders columns with arrows, has no header sort or resize and hides views behind an icon, and its "Organisation" column reads "Non rattaché" on every row.

Delivery status of the earlier L21 and L21b (checked on `dev` by the CRM audit; PRs #78 to #87 merged): SV-TaskOwner, SV-MultiSession, UX-Deals, UX-Tags, UX-Misc and UX-Tasks are DELIVERED. CLEAN-Legacy is PARTIAL: the Supabase provider (`providers/supabase/*`, the `backend: "supabase"` branch of `providers/default.ts`) and the Supabase keys of `RuntimeConfig` remain, which become UI-54; FakeRest and the English message catalogue are left as they are and reported. UX-ContactsGrid is PARTIAL: inline edit, column chooser and saved views work, but column drag order, header sort, resize, the active view marker and view tabs are missing (UI-28, UI-33, UI-34). The "L21 postponed until 2026-12-07" statements in the plan are obsolete.

### 16.2 Owner rules, restated as acceptance constraints

- U-R1 All text French; the name is COSMO CRM; no English string in any screen, tooltip, toast or accessible name (checked at 360, 390, 430 and 1440 px).
- U-R2 One surface and a single focus ring: one page surface, one accent (`--brand`), the focus outline is the same on every control.
- U-R3 1 action = 1 registry icon (`misc/actionIcons.ts`, `IconAction`) with a tooltip, long press on touch; no text buttons.
- U-R4 No new confirmation: a delete is immediate with a toast "<objet> supprimé" and Annuler (6 s, 10 s for accounts and domains); no dialog.
- U-R5 Phones at 360, 390 and 430 px: every interactive target at least 44 px, no horizontal overflow, safe areas respected.
- U-R6 No keyboard shortcuts and no shortcut hints; keyboard operation of ordinary controls (tab, enter, escape) is not a shortcut and stays.
- U-R7 Drag and drop first for moving things (events, deals, mails, columns), with a touch equivalent (long press) and an icon alternative.
- U-R8 Single entry: the only sign-in is the Stalwart admin@-provisioned account; no account creation, sign-up or forgot-password route or link reachable from /login; Stalwart web pages not exposed. Test: at 360, 390, 430 and 1440 px, /login contains no link or button to sign-up, register or forgot-password; a request to /signup, /sign-up, /register and /forgot-password returns the login page or 404; the Stalwart web UI paths are not served by the app origin.

### 16.3 Design-system targets

Defined once (UI-01, UI-03 to UI-06) and adopted by every screen parcel.

- Brand: `--brand` #5d55d6 light, #9e99f1 dark; `--ring` = `--brand`; primary buttons stay zinc; active navigation (3 px bar), focus ring, switches and links use `--brand`; the login reads the same token.
- Surfaces: one page surface; `--elevated` #fff light and #121216 dark with a 1 px edge `--elevated-border`; `--shadow-pop` 0 8px 30px oklch(0 0 0 / .18); `--shadow-menu` 0 4px 16px oklch(0 0 0 / .12); dark sidebar #0d0d10.
- Type: xs 12/16, sm 13/20 (default UI), base 14/22, lg 16/24 weight 600 (section), xl 20/28 weight 600 (page title), 2xl 28/34 (figures); no `text-[13px]` or `text-[22px]`; mono 12.5 px only for addresses, DNS and logs.
- Spacing: 4 px base (4, 8, 12, 16, 24, 32); rows 48 px desktop and 56 px mobile; field gap 16, section gap 32; page gutter 16 px mobile and 24 px desktop owned by one `PageShell`; content max width 1120 px, forms 720 px.
- Control heights: 36 px desktop (32 dense); 44 px everywhere under 768 px, enforced by a bounding-box probe.
- Radius 8 px, popovers 12 px, pills 999 px.
- Motion: `--ease-out` cubic-bezier(.2, .8, .2, 1); 120, 200 and 320 ms; sliding tab underline; row fade stagger 20 ms (at most 8 rows); route fade of 8 px; `prefers-reduced-motion` respected.
- Tooltips: delay 500 ms, close delay 0, skip window 300 ms, one open at a time, 120 ms fade.
- Toasts: bottom-centre on desktop, top under the safe area on a phone, 4 s (6 s with Annuler), at most 2 stacked.
- Shared parts: `EmptyState` (40 px icon, title, optional icon action), `PageSkeleton`, `ErrorState` with a retry icon, `Select` (Base UI, styled as an input), `SwitchRow`, segmented control, chips, sheets (side sheet on desktop at most 560 px, bottom sheet on a phone), French 24 h date-time field. One tab style (level 1 underline), segmented for level 2, chips for filters.
- Mobile shell: bottom tab bar of 56 px plus safe area (Messagerie, Agenda, Contacts, CRM, Plus), Plus is a sheet of grouped 44 px rows, one 52 px top bar (title, search icon, avatar).

### 16.4 Objectives (acceptance, measured by Playwright and component tests)

- H1 0 immediate delete without Annuler, anywhere (Administration, mail, tasks, companies, contacts, agenda); Annuler restores and sends no DELETE; one DELETE after the toast expires; no dialog.
- H2 0 native `<select>` and 0 `datetime-local` on every route.
- H3 At 360, 390 and 430 px, content starts at y <= 112 px under the shell, and the first mail message at y <= 200 px.
- H4 0 interactive element below 44 px under 768 px on every route (probe over all routes and both roles, both themes).
- H5 Agenda: every event is clickable (detail sheet) and draggable (move, resize, create by drag); at 1440 px the week shows 7 columns with no horizontal scroll, 3 days at 390 px; month shows at most 3 chips and "+N".
- H6 Every load error shows `ErrorState` with a retry that refetches; every empty list uses `EmptyState`; every slow load shows a skeleton and the content does not jump.
- H7 One accent: the focus outline equals `--brand` on every route; dark overlays have a 1 px edge and a shadow; tooltips open after 400 to 600 ms and never two at once.
- H8 Page rhythm: the h1 is at x = 16 px (phone) and 24 px (desktop) on every page; Réglages sections never clip at 390 px.
- H9 Contacts grid: columns reorder by drag, headers sort, widths resize, all three persist after reload; saved views are tabs with the active one marked; the Organisation column no longer reads "Non rattaché" for a contact with a company; Responsable shows a name.
- H10 Mail: attachments, recipients and quotes keep structure (chips, inline reply, no empty drafts); advanced search filters apply on the server; drag onto a folder moves with Annuler.
- H11 PWA: install affordance where the browser allows it, `theme-color` follows the chosen theme, manifest shortcuts.
- H12 0 console or CSP error, 0 English text, no `Ctrl` or `⌘K` text, Ctrl/Cmd+K does nothing (INT-17), on every route at the four widths.

### 16.5 Scope

Included: the design-system kit; mobile shell and navigation; undo on every delete; agenda (week grid, event detail, drag and drop, French event form, side column, month and list views, invitations panel); mail list, reader, compose, drag and swipe, server-side search filters; CRM screens (home, contacts grid and record and forms, deals board and phone, tasks, tags, companies, import, skeletons); Réglages master-detail and panels; Administration and System screens; Devices and AI access; login polish; PWA metadata and install; removal of the dead Supabase provider and its `RuntimeConfig` keys; one acceptance sweep.

Excluded: all INT scope (section 15: invitations in mail, mail side panel, mail to task, deal and note, contact timeline, event and contact linking with guest chips, global search over mail and events, the Ctrl/Cmd+K removal which is INT-17); server features that no screen here needs (recurrence rules, shared mailboxes, labels and masked addresses D32, new calendar sync); removal of FakeRest and of the English message catalogue; badge counts; offline mode. One server change is inside the scope because a screen needs it: the device and browser label of a session (UI-22) and the server-side mail search filters (UI-41). Forbidden: keyboard shortcuts, text buttons, new confirmation dialogs, English text, a second accent colour.

### 16.6 Constraints and dependencies

Frozen by this docs PR; execution follows `docs/MISSION.md` Domain 28. UI parcels that edit a file that an INT parcel also edits depend on that INT parcel (listed per parcel). UI and INT batches may run concurrently only when their file sets are disjoint; ORCHA decides at launch. Registries (`misc/actionIcons.ts`, the FR message catalogue, `server/src/app.ts`) take append-only one-line edits from several parcels of one batch; every other file is edited by one parcel per batch. The new date-time field and `Select` use the existing Base UI and Tailwind stack; no new runtime dependency is planned (an ADR is needed if one is proposed).

### 16.7 Risks

- R-U1 Concurrency with INT on shared screens (reader, list, agenda, contacts, deals, settings): mitigated by explicit dependencies and file-disjoint launch checks; cost: the agenda parcels wait for INT-8 and INT-15.
- R-U2 Size: 52 parcels, 64 agent-days after the Domain 29 amendment (range 48 to 96; 12 of them deferred to L59); the quota curve may spread the ten batches over several windows.
- R-U3 The audits ran on repo JMAP and CalDAV fakes, not on real Stalwart, and on seeded data: findings marked [Likely] or [Guessing] in the audits (CR-09, CR-11, CR-12, CR-17, MA-14, MA-22) are re-verified at parcel start; a finding that no longer reproduces is closed in the PR body, not coded.
- R-U4 Replacing the scrolling strip by a bottom tab bar changes habits and the content height on every phone screen; the sweep measures y <= 112 px and 44 px targets.
- R-U5 Drag and drop on touch (long press) differs between iOS Safari and Android Chrome and cannot be fully proven in Chromium: each drag parcel keeps an icon alternative and the owner recette checks both.
- R-U6 Token and overlay changes touch every screen at once (UI-01); mitigated by screenshots at four widths in both themes on each later PR.
- R-U7 The session device label (UI-22) may need a stored user agent and a small migration; sized M for that reason.
- R-U8 Home counts (UI-20) read several endpoints; a count that disagrees with its list is a defect, tested against the API.

### 16.8 Definition of done

Owner rules U-R1 to U-R8 (including the single-entry rule U-R8) are checked by UI-11 and UI-55. Each UI parcel: its acceptance test green and Playwright run at 360, 390, 430 and 1440 px in light and dark; screenshots of those eight states attached to the PR; no English text; no console or CSP error; no element under 44 px below 768 px; no new shortcut, native select or `datetime-local`; independent review and a fresh Haiku test (verdict VERT), merged on `dev`. The amendment as a whole: UI-55 (acceptance sweep) green over every route, all objectives H1 to H12 met, and the owner recette of the phone widths and the agenda drag on iOS and Android signed.

## 17. Amendment 2026-12-04: contact hub and conversation mail (HUB)

Owner demand of 2026-12-04, in three parts: the e-mail client must work like a messaging app, "a real masterpiece where everything is interconnected"; the contact is the main node and everything else (mails, appointments, tasks, actions) hangs from it, while global views are kept; and, from the earlier report in section 15, an appointment written in a mail is not placed in the calendar and nothing is detected automatically. Plan: `docs/MISSION.md`, Domain 29 (batches L52 to L58, then the deferred pool L59 and the acceptance sweep L60). Sections 15 (INT) and 16 (UI) stay in force except where this section amends them (17.3, 17.10).

### 17.1 Context

Three expert framing notes of 2026-12-04, treated as data: the CPO note (vision, object model, top-10 user jobs, MVP slice, postponements, risks), the CTO decision note (facts, sizing, data model, options, freshness, isolation, API, budgets, security items) and the design note (information architecture, hub layouts at 1440 and 390 px, conversation list, cards, drag and drop, accessibility, eight acceptance checks). ORCHA decided the open questions of those notes (17.3) under the owner's standing autonomy order.

Facts at dev 05337379 (CTO note, verified against the code by its author):

- Mail and calendar are read live from Stalwart with the admin key and an `accountId`; there is no mail copy in SQLite and no `Email/changes`, EventSource or JMAP push in the code. Web Push polls every 60 s with a `receivedAt` cursor, for subscribed users only.
- Contacts are a mirror (`contact_refs`); addresses live in `email_jsonb` with no index; one address per contact is assumed by the current UI.
- `appointments.contact_id` exists but nothing writes it; INT-4 (address to CRM context) is done and reads live.
- JMAP `Email/query` filters by from, to, cc and bcc but cannot group by correspondent, so a conversation list and a per-contact thread need an index.
- Untested on a real Stalwart 1.2.1: `Email/changes`, `CalendarEvent/changes`, EventSource with an impersonated `accountId`, and from/to query latency on 10 000 mails (gate HUB-0).

### 17.2 Vision

- Each person you work with is one conversation: mails, appointments, tasks, deals, notes and links in one chronological thread, on the contact page `/contacts/:id`.
- The mailbox is the same conversation seen from the inbox, with the contact one tap away; folders remain one icon away for what is not a conversation.
- Nothing is typed twice: the app detects, inserts or proposes, and the user confirms or undoes with one icon. Nothing is ever sent without a user tap.

### 17.3 Decisions (ORCHA; the owner may override any of them)

| ID | Question | Decision |
|---|---|---|
| D-H1 | Centre of the product | The contact hub `/contacts/:id` is the centre: a unified timeline (mail bubbles and system cards for appointments, invitations, tasks, deal stage changes, notes, links), a docked composer, and a side panel on desktop or tabs on a phone. It replaces `ContactShow` and subsumes UI-29 |
| D-H2 | Where mail opens | "Messagerie" opens on a conversation list, one row per contact with all its addresses; unknown senders are grouped per address under "Nouveaux expéditeurs" with a "Créer le contact" icon; the classic folder view is one icon away and keeps Corbeille, Indésirables, Brouillons and search. Global views kept: Messagerie, Agenda, Contacts, CRM (Affaires, Tâches, Entreprises), Tableau de bord; every person avatar or name anywhere links to the hub |
| D-H3 | Privacy | Mailboxes are private, records are shared. On a shared contact a collaborator never sees another user's mails, subjects, counts or mail links; other users' appointments show date and owner only |
| D-H4 | Architecture | CTO option C (hybrid): `contact_addresses` (migration 0026); a per-user private metadata-only mail index (0027; no bodies, no previews); an event index (0028); one feed worker per user shared by push, INT-3 invitations and INT-6 detection; an SSE channel `/api/events` carrying ids only; one choke point `mailScope`; the index is a rebuildable cache. Migrations 0024 and 0025 stay reserved for INT-9 and INT-3 |
| D-H5 | Detection and the calendar | INT-6 and INT-7 stay in the MVP (the owner's explicit pain). Amends D-I1 and I4: a detected appointment with an explicit date AND time, in a mail from a KNOWN contact, whose sender is verified by the INT-1 rule, read from the feed, is inserted automatically as tentative with an undo toast ("Annuler") and a timeline card; everything else is a suggestion card ("Ajouter à l'agenda"). A verified iMIP invitation is inserted as tentative (D-I2 unchanged). No outbound message without a user tap |
| D-H6 | LLM | None in the MVP; D-I1 holds (mail content never leaves the server) |
| D-H7 | Look | Messaging genre with the project's own palette and tokens (section 16.3); no WhatsApp branding, colours, bubble tails, double ticks or wallpaper |
| D-H8 | Spike gate | HUB-0 (Email/changes, EventSource with an impersonated `accountId`, from/to latency on 10 000 mails) runs on the local Stalwart fixture if one can be started without Docker; otherwise it is an Operator parcel run by ORCHA, read-only, against production with the owner's admin mailbox. HUB-3 to HUB-5 depend on it. Fallback: polling every 15 to 20 s plus a 30-day reconcile |

Interpretations made while writing the plan (owner may override): "verified" in D-H5 means the INT-1 verified flag (sender authenticated), so an unverified sender only ever produces a suggestion card [Likely]; the conversation row shows the last subject, not a body preview, because D-H4 forbids storing previews; pinning, swipe actions on conversations, "ignore this sender", a newsletter class ("Bulletins") and thread attachments in the Fichiers section are later work.

### 17.4 Objectives (acceptance, measured by Playwright, component and server tests)

Baselines were not measured; the numbers below are targets proposed by the notes [Guessing].

Jobs (CPO note, top 10):

- HJ1 Reply with the full history in view: opening a conversation from the inbox shows the thread with 0 extra taps; a reply needs at most 2 taps from the thread.
- HJ2 Accept an invitation received by mail: 1 tap, event in the Agenda, organizer notified, at most 5 s; 100 % of the fixture iMIP set (INT-2).
- HJ3 Free-text French appointment: a card or an automatic tentative event on at least 85 % of true appointments and at most 5 % false positives on the corpus (INT-6 spike: 26 of 28 and 1 of 15); added or undone in 1 tap. Automatic insertions on the 17 corpus negatives: 0.
- HJ4 Unknown sender to contact: 1 tap; the past mails of that address appear in the thread at once.
- HJ5 Prepare a meeting: from an Agenda event reach the contact's last 5 exchanges in at most 2 taps.
- HJ6 Task from a mail: 1 icon; the task is linked and visible in the thread and in Tâches.
- HJ7 Everything about a person: the hub timeline holds 100 % of linked mails, events, tasks, deals and notes; the global search returns the contact in the first 3 hits.
- HJ8 Follow a deal: from a deal card to the contact's hub in 1 tap.
- HJ9 Morning triage on a phone (390 px): 20 messages in under 2 minutes with 44 px targets and Annuler (classic list actions of UI-10 and UI-43; conversation swipe is later work).
- HJ10 Dashboard "À traiter" is later work (17.5); its job is covered by the Non lus chip and the hub for now.
- Every job: no new confirmation dialog, French UI, verified at 360, 390 and 430 px.

Performance budgets (CTO note, p95, 10 000 mails, local SQLite):

- HP1 Timeline first page (30 rows) under 300 ms (expected 50 to 120 ms).
- HP2 Conversation list (50 rows) under 200 ms.
- HP3 Send acknowledged in the UI under 1 s.
- HP4 Backfill of 10 000 mails under 5 min, throttled to at most 1 request per second.
- HP5 Index size under 5 MB per 10 000 mails.
- HP6 Index lag p95 under 20 s by polling, under 3 s with EventSource (if HUB-0 proves it); one JMAP query per user per tick regardless of the number of consumers.

Design acceptance checks (design note, Playwright at 360, 390, 430 and 1440 px):

- HD1 One tap on the avatar or name from each of mail row, agenda event sheet, deal card, task row and search result lands on `/contacts/:id` of the same id (5 origins by 4 widths).
- HD2 Hub at 1440 px: `scrollWidth = clientWidth`, three zones visible; at 360, 390 and 430 px: no horizontal scroll, the composer, the tab strip and the tab bar have disjoint boxes, the first timeline item is at y <= 200.
- HD3 A fixture contact with 2 mails, 1 appointment, 1 task, 1 deal stage change and 1 note shows 6 items in date order with the right card types.
- HD4 Every interactive element under 768 px is at least 44 px on the conversation list and the hub; no text button; duplicate-icon test green.
- HD5 Conversation list: 3 rows for 5 mails of 3 senders; an unknown sender row shows "Créer le contact"; one tap creates the contact, the row moves, Annuler restores it, no dialog.
- HD6 A fixture iMIP REQUEST shows the invitation card in at most 1 s; one tap on Accepter sends one REPLY and the event is in the Agenda; Annuler removes it. A text mail "jeudi 14h" from a known verified contact inserts one tentative event with a toast and a card; from an unknown sender it shows a suggestion card, and "Ajouter à l'agenda" creates exactly one event with the contact as guest.
- HD7 Drop a `.pdf` on the composer: a chip appears and the send includes it; the icon alternative does the same. (Drop of a mail on a deal card and drag to the agenda stay in INT-11 and INT-8.)
- HD8 Delete (contact, note, task) shows "<objet> supprimé" with Annuler, no `[role=dialog]`; 0 English text, 0 console error, no Ctrl K text, at 4 widths in both themes.

Security (CTO note, section 10):

- HS1 The cross-user test list of 17.6 is green; it is a merge gate for every parcel that touches the index or a hub route and a release gate (HUB-14) before any `dev` to `main` release that contains them.
- HS2 Zero new outbound connection from the server; every new route is `own-account` and zod-validated; the mail index is absent from the `ENTITIES` whitelist and from exports; every automatic insertion and every send writes an audit row.

### 17.5 Scope

In: `contact_addresses` and address resolution; the private mail index and the feed worker (incremental, backfill, reconcile); the event index; the timeline, conversations, send and SSE APIs; the hub UI (header, timeline bubbles, system cards, docked composer, side panel or tabs); the conversation list and unknown senders; deep links from every global view; the shared feed adopted by push, INT-3 and INT-6; automatic tentative insertion with undo (D-H5); the HUB-0 spike; the cross-user gate; the acceptance run.

Out (later): conversation swipe, pinning, "ignore this sender" and a "Bulletins" class; company roll-up hub; thread attachments in the Fichiers section (note attachments only for now); dashboard "À traiter"; last-exchange date on deal cards and as a contacts grid column; shared colleague threads or per-mail sharing; LLM extraction; free-busy and scheduling assistant; sending iMIP for CRM-created appointments (ADR-013, recipe OP8); keyboard shortcuts; read tracking.

Forbidden: text buttons, new confirmation dialogs, English text, keyboard shortcuts, a second accent colour, mail bodies or previews stored outside Stalwart, another user's mail data in any response, any outbound message without a user tap, WhatsApp branding (D-H7).

Postponed to keep the plan small (CPO note, section 6): UI-12 to UI-16, UI-18, UI-23, UI-25, UI-33, UI-34 and UI-52, plus UI-36 (depends on UI-33), 12 parcels in all, form a deferred pool L59 executed after the MVP; INT-8, INT-11, INT-14 and INT-7 are not deferred because they are already planned in L37 to L40 and none touches the hub files. Owner rules outrank the MVP cut (ORCHA decision): UI-09 (U-R4, undo of admin deletes), UI-11 (U-R8, `/login` check), UI-26 (U-R1, French-only import page), UI-28, UI-48 and UI-49 (U-R7, drag and drop; H5, H9) were first listed in the pool and are restored to their original batches L44, L44, L47, L48, L45 and L46. Until L59 runs, the objectives carried by the deferred parcels are not met: UI-12 and UI-16 (no native select, H2) and the Administration, Devices, AI access, antispam, account menu, tags and contacts-views polish of UI-13 to UI-15, UI-18, UI-23, UI-25, UI-33, UI-34, UI-36 and UI-52. The owner is told this before L59 is scheduled and may pull any of them forward.

### 17.6 Constraints

- Owner rules U-R1 to U-R8 (16.2) apply unchanged: French only, one accent, one registry icon per action, no new confirmation, phones at 360, 390 and 430 px with 44 px targets, no keyboard shortcut, drag and drop with an icon alternative, single entry.
- Stack unchanged; no new runtime dependency; no new outbound host; server only (mail content reaches only the user's browser).
- Data model (D-H4): `contact_addresses(contact_id, address_norm, is_primary, kind)` with `address_norm` = trim, lowercase, IDN to ASCII (no plus-tag or dot stripping), indexed non-unique, rebuilt in the same transaction as mirror sync, write-through and merge, backfilled from `email_jsonb`; `contact_id` is never stored in mail rows (resolved by join, so merges stay correct). Index (0027): `mail_index`, `mail_party`, `mail_correspondent`, `mail_index_state`, metadata only (subject clipped to 200 characters). Event index (0028): `event_index` plus attendee addresses. Each migration is additive and the index tables can be dropped and rebuilt.
- API (all `own-account`, zod): `GET /api/contacts/:id/timeline?kinds=&cursor=&limit=30` (keyset on `(ts, kind, id)`, no bodies); `GET /api/mail/conversations` and `GET /api/mail/conversations/:key/messages`; `POST /api/contacts/:id/messages` (recipient chosen from that contact's addresses, never a free address; threading headers from the last message; idempotency key; audit row; rate limit); `GET /api/events` (SSE, ids only, per-user connection cap); `POST /api/intake/:id/undo`. Bodies and attachments stay live in JMAP through the existing render routes.
- Freshness: one feed worker per user, running only for users with an open session or a push subscription; mode (changes, EventSource or polling) set by HUB-0; backfill resumable and throttled; moves and deletes by `Email/changes` or a 30-day reconcile every 5 min plus validate-on-open (a 404 drops the row).
- Isolation: every index query takes `actor.userId` from the session, never from the URL or body; all access goes through `mailScope`, whose functions all require `userId`; the timeline never accepts an `accountId`; a super-admin switching mailbox sees only their own mail in the hub.
- [SEC] items: (1) the privacy leak on a shared contact, one choke point and a test that enumerates every route touching `mail_*`; (2) From-header spoofing: match by address only, "unverified" badge from `Authentication-Results`, no automatic action for an unverified sender, no silent use of `Reply-To`; (3) `authorizeMailIndexer`, import-restricted like `authorizePushPoller`, with a test; (4) subjects rendered as text and clipped, all SQL parameterised; (5) the index is not in `ENTITIES`, rows are purged when a user is disabled or deleted, backups hold private subjects (documented in `docs/OPERATIONS.md`); (6) SSE authenticated, per-user, ids only; (7) send from the hub: CSRF, recipient bound to the contact, `assertHeaderText`, recipient and rate caps; (8) denial of service: indexer throttle and clipping of poison messages; (9) merge safety: `contact_addresses` rewritten transactionally on merge.
- Cross-user tests (merge gate): B reads the timeline of a contact where only A exchanged mail and gets zero mail rows; B's conversation list and SSE never include A's data; a super-admin switching mailbox still sees only their own mail in the hub; B cannot send with A's identity; a disabled user's index rows are purged; two users with the same correspondent keep separate counts; a forged From matching a contact shows as unverified and triggers no automatic action.

### 17.7 Dependencies

Stalwart 1.2.1 behaviours measured by HUB-0; INT-0 (merged), INT-1, INT-4, INT-6 and INT-9 (in progress or done), INT-2, INT-3, INT-7 and INT-13 (planned L37, L38); design kit UI-01 to UI-05 and UI-07; existing `submit/send.ts`, `recipients.ts`, the push scheduler and `calendarReader.ts`, `useUndoableDelete`, `IconAction`. An external test mailbox (D-I6) remains pending and still limits the real-sender evidence of INT-0 and the 200-mail gate of INT-16.

### 17.8 Risks

| ID | Risk | Likelihood, impact | Action |
|---|---|---|---|
| R-H1 | Cross-user leak on shared contacts: the one place where private mail meets shared records, and SQLite has no row-level security (critical) | Medium, High | Single `mailScope` choke point, mandatory `userId` in every signature, route-enumeration test, the seven cross-user tests as merge gate, HUB-14 as release gate |
| R-H2 | Index drift or Stalwart gaps (`Email/changes`, EventSource unproven) | Medium, Medium | HUB-0 gate, rebuildable cache, 30-day reconcile, validate-on-open, polling fallback |
| R-H3 | Wrong identity matching: one person with two addresses, shared mailboxes such as contact@, mailing lists merge or split threads | Medium, Medium | Never auto-merge; non-unique address index with ambiguity flag (oldest wins); manual merge exists; unmatched addresses stay under "Nouveaux expéditeurs" |
| R-H4 | Chat feel against e-mail reality: HTML newsletters, long quoted threads, cc lists, subject changes break a strict bubble view | High, Medium | Bubbles show the new part with the quote collapsed; "Voir l'original" in the sandboxed frame is mandatory; subject shown as a divider when it changes; a "Bulletins" class is later work |
| R-H5 | Automatic insertion of a false positive erodes trust (D-H5) | Medium, Medium | Known contact, verified sender, explicit date and time only; tentative state; undo toast and card; per-user switch; audit row; 0 insertions on the corpus negatives; the 200-real-mail gate of INT-16 |
| R-H6 | Spoofed From or forged iMIP triggers an action | Medium, High | Address-only matching, verified flag, no action for unverified senders, reply never uses `Reply-To` silently |
| R-H7 | Scope and churn: the hub replaces several parcels already planned or in progress | High, Medium | Reconciliation by annotation (MISSION Domain 29), no in-progress parcel re-planned, ORCHA decides launch order, the hub ships read-only first then actions |
| R-H8 | Performance of the index or of a thread build on large histories | Low, Medium | HP1 to HP6 budgets measured in HUB-6, HUB-7 and HUB-25 |
| R-H9 | Admin-key blast radius of a new background reader | Low, High | `authorizeMailIndexer` import restriction and test; throttle; read-only queries |
| R-H10 | The design resembles WhatsApp | Low, Medium | D-H7; own palette and tokens; design review in HUB-15 and HUB-16 |
| R-H11 | Drag across routes is heavy and differs between iOS and Android | Medium, Low | Only the file drop on the composer is in this scope, always with an icon alternative; mail-to-deal and mail-to-agenda drags stay in INT-11 and INT-8 |
| R-H12 | Stalwart iMIP behaviour with a real external sender is unknown (D-I6) | Medium, High | INT-0 first; fallback of R-I1 |
| R-H13 | Rendering and layout collisions with the high-end UI plan on mail and contact files | Medium, Low | Explicit dependencies in Domain 29; a rescoped parcel (UI-44) moves behind the API it needs |

### 17.9 Definition of done

Objectives HJ1 to HJ9, HP1 to HP6, HD1 to HD8 and HS1 to HS2 verified on the deployed instance with an external mailbox (or, until D-I6 is settled, with the fixtures and the documented gap); the HUB-0 notes record the chosen freshness mode; the seven cross-user tests and the route-enumeration test green (HUB-14); every parcel merged on `dev` after an independent review and a fresh Haiku test (VERT); `[SEC]` reviews signed on every parcel tagged `[SEC]`; screenshots at 360, 390, 430 and 1440 px in both themes on every UI parcel; `docs/OPERATIONS.md` updated (feed worker, index backups, SSE caps, kill switch of automatic insertion); decisions D-H1 to D-H8 recorded above; the owner recette of the hub and the conversation list on a phone signed.

### 17.10 Mapping and reconciliation

| Item | Where it lands |
|---|---|
| D-H1 hub | HUB-15, HUB-16, HUB-17, HUB-18, HUB-19, HUB-20 (UI-29 superseded) |
| D-H2 conversation list, folders, unknown senders | UI-44 (rescoped), HUB-7, HUB-21 (UI-19 folded) |
| D-H2 every avatar links to the hub | HUB-23, HUB-24 |
| D-H3 privacy | HUB-2, HUB-6, HUB-7, HUB-14 |
| D-H4 architecture | HUB-1 to HUB-5, HUB-10, HUB-11, HUB-13 |
| D-H5 detection and automatic insertion | HUB-12, HUB-17 (INT-3 and INT-6 triggers move to the feed: HUB-11, HUB-12) |
| D-H6 no LLM | no parcel (constraint) |
| D-H7 look | HUB-15, HUB-16 (design review) |
| D-H8 spike | HUB-0 |
| HJ1 | HUB-8, HUB-16, HUB-19, UI-44 |
| HJ2 | INT-2, HUB-17 |
| HJ3 | INT-6, INT-7, HUB-12, HUB-17 |
| HJ4 | HUB-21 |
| HJ5 | HUB-24 |
| HJ6 | INT-9, HUB-18 |
| HJ7 | HUB-6, HUB-16, HUB-18, INT-14 |
| HJ8 | HUB-24 |
| HJ9 | UI-10, UI-43 (classic list) |
| HP1 to HP6 | HUB-2 to HUB-8, HUB-25 |
| HD1 | HUB-23, HUB-24, HUB-25 |
| HD2 to HD8 | HUB-15 to HUB-21, HUB-25 |
| HS1, HS2 | HUB-2, HUB-6 to HUB-8, HUB-13, HUB-14 |

Reconciliation of existing plans (annotated in place in `docs/MISSION.md`, nothing deleted): INT-5 dropped (replaced by the hub header and an "open hub" entry in the mail view); INT-12 superseded by the timeline API (HUB-6) and the hub UI; INT-3 and INT-6 keep their parcels and consume the shared feed (INT-3, not yet started, ships a temporary own trigger that HUB-11 removes; INT-6 is in progress, its detector stays and only its trigger moves, HUB-12); INT-4 stays done and HUB-9 adapts it to `contact_addresses`; INT-13 no longer edits the contact page (its contact appointments block moves into the hub timeline); UI-29 merged into the hub; UI-44 rescoped to conversation per contact and moved behind HUB-7; UI-19 folded into unknown senders; the deferred pool of 17.5 (12 parcels; UI-09, UI-11, UI-26, UI-28, UI-48 and UI-49 restored to their batches by the owner rules); UI-55 moved behind the pool. Domain 28 totals after the amendment: 52 parcels, 64 agent-days (UI-29, UI-19 and UI-44 not counted there, UI-55 counted once); Domain 29: 27 parcels, 35.5 agent-days.

## 18. Amendment 2026-12-07: assistant and MCP (AI)

Owner decision of 2026-12-07: the assistant is a language model connected by API; the owner handles the model. The CRM provides the safe surface (OAuth, MCP, approvals) and the assistant behaves as one more MCP client with no special privilege. Roadmap: `docs/ROADMAP.md`. Plan: `docs/MISSION.md`, Domains 30 to 36 (batches L61 onward). Where this section and sections 1 to 17 disagree on AI access, this section wins, except D-I1 and D-H6, which stay in force (see 18.7).

### 18.1 Context

- Delivered, pending merge into `dev` (PR 278 and PR 279, branch `claude/mcp-ui`): OAuth 2.1 authorization server (ADR-019), MCP server on `/mcp` generated from the OpenAPI source (ADR-020, `docs/mcp.md`), approval queue with `Idempotency-Key` and undo (ADR-021), connected apps and approvals screens, secret redaction, scope filtering of search and activity.
- `crm_` API keys still exist and are legacy: they stay accepted but are no longer the recommended path.
- Known limits recorded in `docs/mcp.md`: no RFC 8707 audience binding; a super-admin token holding `mail:read` plus an admin scope reads any mailbox; an interrupted request under an `Idempotency-Key` stays at 409 for 24 hours.
- No assistant loop, no evaluation bench and no model configuration exist yet.

### 18.2 Goals

- G1: any MCP client authorized by the owner can do what the UI does, within the scopes granted, and nothing else.
- G2: no send, delete, merge, invitation reply or admin change by a Bearer credential happens without a human tap, and each one can be undone from the audit log.
- G3: an assistant (external model plugged over API) handles routine CRM work in French, measured on a bench before it is trusted.
- G4: the base is safe to operate: searchable, backed up off site, covered by an automatic end-to-end lane.

### 18.3 Decisions

| ID | Question | Decision |
|---|---|---|
| D-A1 | Who issues tokens | The CRM is its own OAuth 2.1 authorization server: PKCE required, dynamic client registration (DCR), RFC 8414 and RFC 9728 metadata, RFC 7009 revocation, access tokens bound to a user and refresh tokens rotated on use. `crm_` API keys stay as a legacy path, session-only to create, scoped, revocable |
| D-A2 | Scopes | Fine scopes per resource and verb (for example `contacts:read`, `contacts:write`, `mail:read`, `mail:send`, `admin:*`). A refreshed token can only narrow its scopes. Read scopes also filter search and activity |
| D-A3 | MCP surface | Built-in MCP server on `/mcp`, one tool per OpenAPI operation, run by `fastify.inject()` on the real route with the caller's header. A parity matrix test fails when a registered route is neither a tool nor listed in `EXCLUDED` with a reason |
| D-A4 | Sensitive actions | Server-side approval queue for send, delete, merge, invitation reply and admin actions made with a Bearer credential. The action is stored with its grant, user and scopes, replays as that user after a human approves, honours `Idempotency-Key`, and can be reverted from `audit_log` (undo is itself held). Approve and reject are session-only and are never tools |
| D-A5 | The assistant | An external model connected by API, acting as an MCP OAuth client with no special privilege: same scopes, same approval queue, same audit. The owner chooses and operates the model; the CRM never embeds one (owner decision 2026-12-07) |
| D-A6 | Evaluation before autonomy | The assistant gets write scopes only after a French evaluation bench passes on read, draft and held-write tasks; the bench lives in the repository and runs without the CRM's mail data |

### 18.4 Acceptance criteria

| ID | Criterion | Verified by |
|---|---|---|
| A1 | The metadata documents (RFC 8414, RFC 9728) are served, a client registers by DCR, completes PKCE, refreshes (old refresh token then refused), and revokes (RFC 7009) | server tests, `server/test/oauth*` |
| A2 | Every MCP tool call fails with 403 when the token lacks the route's scope; search and activity omit what the read scopes do not cover | server tests |
| A3 | `server/test/mcp-parity.test.ts` fails on a route that is neither a tool nor excluded, and on a tool whose route disappeared | parity matrix test |
| A4 | A Bearer delete, merge, mail send, invitation reply or admin write answers PENDING with a `pendingActionId`, does nothing until approved by a session, then runs once; a replay with the same `Idempotency-Key` returns the first answer | server and e2e tests |
| A5 | Undo of an audited change restores the record; an undo by Bearer is held; undo of a create needs the delete scope | server tests |
| A6 | Secret fields never appear in approval details or the idempotency cache replay | server tests |
| A7 | The assistant loop connects through OAuth as an ordinary client and its tool list equals the list of any other client for the same scopes | integration test (AI-3) |
| A8 | The French bench reports a success rate per task class and fails the lane below the threshold set in AI-2 | bench run |
| A9 | Search uses FTS5 with the same results order contract as the `LIKE` version on the existing fixtures; a restore from an off-site backup yields a database passing the integrity check | tests and operator drill |
| A10 | The end-to-end suite runs automatically on a lane without a person starting it | CI evidence |

### 18.5 Scope

In: items of Domains 30 to 36 of `docs/MISSION.md`. Out: hosting, fine-tuning or choosing a model; sending mail content to any model without the owner's decision (18.7); a second user population; native mobile apps.

### 18.6 Constraints and dependencies

- English in committed files; French only in runtime strings and `docs/ROADMAP.md`.
- Dependencies: PR 279 merged into `dev` before any Domain 30 follow-up; CircleCI heavy lane PR 280 needs a checkout key that is still missing (operator action); Stalwart stays the identity and mail source.
- Every parcel tagged `[SEC]` in the plan needs a security review before merge.
- Every action taken through MCP is undoable from `audit_log` where its target is stored in the CRM database; contacts stored in Stalwart are the documented exception (O12, Q2).
- The section 16 UI rules (French text, one action = one registry icon with a tooltip, no confirmation dialog, undo toast, no keyboard shortcuts) apply to every new screen introduced by this amendment.

### 18.7 Open question to the owner (tension, not decided)

D-I1 and D-H6 say mail content never leaves the server and no LLM is used on it. An external model connected by API reads whatever its scopes allow, so granting `mail:read` to the assistant sends mail content to that model's operator. This amendment keeps D-I1 and D-H6 as written. Until the owner changes them in writing: the assistant gets no `mail:read` scope, and tasks on mail (summaries, drafts, detection) are out of the assistant's bench and tools. Options for the owner: (a) keep as is, the assistant works on contacts, companies, deals, tasks, notes and agenda only [recommended]; (b) allow `mail:read` for a model the owner operates on the owner's own infrastructure; (c) allow it for any model, with the data-protection consequences accepted.

### 18.8 Risks

| ID | Risk | Likelihood, impact | Mitigation |
|---|---|---|---|
| R-A1 | A prompt injection in CRM data makes the assistant request a destructive action | High, High | Approval queue (D-A4), narrow scopes, no `mail:read` by default (18.7), audit and undo |
| R-A2 | Stolen refresh token | Low, High | Rotation, revocation, user-bound tokens, per-grant list in the UI |
| R-A3 | Token used for another resource (no RFC 8707 audience binding) | Medium, Medium | MCP-8 enforces the resource indicator |
| R-A4 | Super-admin token reads every mailbox | Low, High | SAFE-1 splits admin and mail scopes |
| R-A5 | The bench passes but real tasks fail | Medium, Medium | Held-out cases, write scopes granted per task class, weekly review of held actions |
| R-A6 | Approval fatigue turns the queue into a rubber stamp | Medium, High | Batch summaries in French, risk label per action, SAFE-3 limits |
| R-A7 | Interrupted request blocks a key for 24 hours | Medium, Low | SAFE-4 releases stale running keys |
| R-A8 | Off-site backup missing when the VPS fails | Low, High | FND-3 and a restore drill |

### 18.9 Definition of done

A1 to A10 verified; every parcel merged on `dev` after an independent review and a fresh Haiku test (VERT); `[SEC]` reviews signed; `docs/mcp.md`, `docs/OPERATIONS.md` and `MEMORY.md` updated; ADRs for the decisions that depart from convention (RFC 8707 binding, assistant loop placement); the owner has answered 18.7 in writing.
