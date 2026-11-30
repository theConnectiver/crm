# ADR-010: Internal credential check and admin API key, the CRM enforces authorization

- **Date**: 2026-11-29
- **Status**: proposed (until the owner accepts it). The verification method is open until spike V1 (sections A and B) reports.
- **Supersedes**: ADR-006 (login delegated to Stalwart through public OIDC)
- **Source**: `docs/PRD.md` section 12 (Amendment 2026-11-29)

## Context

Atomail is merged into the CRM: one application with five modules (CRM, Mail, Calendar, Contacts, Administration) and several Stalwart accounts as users. The owner wants the Stalwart web interface (`/login`, `/admin`, `/account`) and the public OIDC flow closed on the Internet. Users must see a CRM-owned login page. Rights must be applied by the CRM, because Stalwart sees only one caller (the CRM) once it talks to Stalwart with an administration key.

## Decision

1. Login page owned by the CRM: email, password, TOTP when enabled on the account.
2. The CRM server verifies the credentials against Stalwart over the server's internal network only. No public Stalwart URL is used by the CRM, and the CRM never stores a user password.
3. The CRM talks to Stalwart with one administration API key (environment variable, never in the repository, never in the browser). The key is distinct from every user credential and from the Sluice API token. The Stalwart client never exports the raw key: it exposes only `stalwartAs(actor)`, usable with an `Actor` produced by the authorization guard. Tests prove the key is absent from logs, HTTP responses and the SQLite file. The spike uses a key and disposable accounts held outside the repository, deleted at its end.
4. The CRM enforces authorization itself: super-admin (admin@cosmohpi.com) can reach every mailbox, calendar, contact and the Administration module; a user reaches only their own mailbox, calendar and contacts, plus data shared by the CRM rules (companies, deals, shared address book).
5. After a successful check the CRM issues its own session cookie (HttpOnly, SameSite=Strict, idle timeout). Roles live in a CRM `users` table keyed by the Stalwart account id. The accounts e.v@mail.theconnective.fr and e.m@mail.freshstartnettoyage.com already exist in Stalwart (created 2026-11-29, no password): the Administration module adopts them (users rows, roles, address book sharing) and the super-admin sets their passwords.
6. Accounts are never created from the login page. The super-admin creates them in the Administration module, which calls the Stalwart administration API and creates the CRM `users` row.
7. Verification method, to be fixed by spike V1 section A: first choice, a JMAP session request with HTTP Basic credentials on the internal address, with the TOTP code in the form Stalwart accepts; second choice, an internal authentication endpoint of Stalwart. Fallback if neither verifies a TOTP account: the CRM manages the TOTP second factor itself (secret encrypted at rest with a key from the environment), Stalwart checks only the password.
8. Per-user data access from the server (mail, calendar) uses the method proven by spike V1 section B: administration key with the target account id, else sharing rights granted to the administration account when an account is created. Stalwart `impersonate` is not usable with an API key and is not planned.

## Alternatives

- Keep ADR-006 (public OIDC, Stalwart login page): rejected by the owner, the Stalwart web interface must be closed.
- Reverse-proxy authentication in front of the CRM: cannot verify TOTP and cannot distinguish users inside the CRM.
- Local CRM passwords: rejected, a second credential store.

## Negative

- The CRM becomes the single enforcement point: one authorization bug exposes every mailbox. Mitigation: parcel A3 is one global middleware that denies by default, with an explicit allowlist (login, healthz) and a route-registry test that fails if a route escapes the guard; it lands before any module that reads Stalwart data per account; a test matrix covers user A against user B and user against Administration.
- The administration key is powerful. Mitigation: stored only in Dokploy, never logged, rotated by the owner, never sent to the browser.
- Login still depends on Stalwart availability (as in ADR-006): if Stalwart is down nobody can sign in, but open sessions keep CRM-only data.
- If the fallback applies, the CRM stores TOTP secrets, which ADR-006 avoided.
- A password check against Stalwart can be used for guessing: the CRM rate-limits login per account and per address (A2 hardening is kept).
