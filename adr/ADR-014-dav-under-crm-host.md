# ADR-014: Phone sync (CalDAV and CardDAV) under the CRM host, through a Traefik route limited to DAV paths

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it)
- **Supersedes**: none
- **Source**: `docs/PRD.md` section 12.5 (Amendment 2026-11-29), `docs/spikes/V1-internal-auth-access.md` section B(c)

## Context

Users want their phones to sync contacts and calendars. The clients use CalDAV and CardDAV, which Stalwart serves. Stalwart's own web paths (`/login`, `/admin`, `/account`, OIDC) must stay closed on the Internet (ADR-010). Mail on phones uses IMAP and SMTP on `mail.cosmohpi.com`, which is not HTTP and is outside this decision.

Spike V1 section B(c) tested DAV under the CRM host. A temporary Traefik file route sent only these paths to Stalwart: `/dav/`, `/.well-known/caldav` and `/.well-known/carddav`. The results:

- `/.well-known/caldav` and `/.well-known/carddav` answered 307 to `/dav/cal` and `/dav/card`.
- `PROPFIND` on `/dav/cal/`, `/dav/card/` and `/dav/pal/` with an app password answered 207. Every `href` was a relative path, and no host name appeared in the body, so links stay on the host the client used.
- A wrong app password answered 401.
- `/login`, `/admin`, `/account`, `/jmap/session` and `/auth/token` on the CRM host answered 404 from the CRM, not from Stalwart, so the route did not open the web paths.

## Decision

- Phone sync goes through the CRM host, `crm.cosmohpi.com`, on the DAV paths only: `/dav/`, `/.well-known/caldav` and `/.well-known/carddav`. A Traefik file route sends those paths to Stalwart and nothing else.
- Phones authenticate with app passwords. App passwords are planned to be created through the Stalwart administration API (planned in AP1, not tested by V1), and are never stored by the CRM.
- No DAV proxy is written inside the CRM. Traefik carries the route.

## Alternatives

- A DAV proxy inside the CRM: rejected, the CRM would carry a second HTTP surface to Stalwart and its own authentication for DAV.
- A separate DAV host (for example `dav.cosmohpi.com`): rejected, kept as the fallback named in risk R11 of docs/PRD.md §12.6 if links or Host headers fail; not needed since V1 B(c) passed.
- Phones use the Stalwart host for DAV directly: not chosen. The Stalwart host is public for IMAP and SMTP, and the route under the CRM host keeps DAV on the one host the CRM already answers, with every other Stalwart path returning 404.

## Negative

- Stalwart may emit absolute links with its own host name in some responses (risk R11 of the PRD). V1 saw only relative links on the paths tested. Not tested: a regular account password on DAV, and a real phone client. Both must be tested in CA1 and AP1 before the route is opened.
- The DAV route is a public surface and must be watched. Mitigation: the route is path-limited, the CRM answers 404 on every other Stalwart path, and the route file is versioned with the ops configuration.
- Only app passwords are tested for DAV. A user who enters a regular account password on a phone would be refused, which is the intended behaviour but must be explained to users.
