# CRM server: login configuration

Login is delegated to Stalwart through OIDC. After the flow the server accepts
only the admin account, failing closed.

| Variable               | Required                                                         | Meaning                                            |
| ---------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `OIDC_ADMIN_SUB`       | yes (server refuses to start without it, except `NODE_ENV=test`) | Exact `sub` claim of the admin account at Stalwart |
| `OIDC_ADMIN_EMAIL`     | no (default `admin@cosmohpi.com`)                                | Admin email, compared case-insensitively when sent |
| `OIDC_SCOPE`           | no (default `openid`)                                            | Scopes requested at login; must include `openid`   |
| `SESSION_SECRET`       | no (default: `session-secret` file next to the database)         | Signing secret, at least 32 characters             |
| `SESSION_IDLE_MINUTES` | no (default 30)                                                  | Idle timeout, slides on use                        |
| `SESSION_MAX_HOURS`    | no (default 12)                                                  | Absolute session lifetime, whatever the activity   |

A login is accepted only if `sub === OIDC_ADMIN_SUB`. When the provider sends an
`email` claim it must match `OIDC_ADMIN_EMAIL` and `email_verified` must not be
`false`; when no email claim is sent, the exact `sub` alone decides. `accountId` /
`account_id`, when present, must equal `"g"`. Anything else answers 403 and logs
the refused `sub` and the reason. The client is public (PKCE): `OIDC_CLIENT_SECRET`
is optional.

### Session secret

When `SESSION_SECRET` is unset, the server reads `session-secret` in the database
folder, or creates it on first start (32 random bytes, hex, mode `0600`). The file
is reused on restart. A file that is too short or corrupt stops the server with a
message naming the file; its content is never printed. See `docs/OPERATIONS.md`
("Session secret").

## How to obtain `OIDC_ADMIN_SUB`

See `docs/OPERATIONS.md` ("Setting OIDC_ADMIN_SUB"): set a placeholder, sign in
once, copy the `sub` from the `login refused` log line, then set it for real.

## Stalwart JMAP client

| Variable                 | Required                                 | Meaning                                                          |
| ------------------------ | ---------------------------------------- | ---------------------------------------------------------------- |
| `STALWART_SERVICE_TOKEN` | for contact sync                         | Bearer token of the service account; never logged                |
| `STALWART_URL`           | no (default `https://mail.cosmohpi.com`) | Base URL of Stalwart; its host must be in `EGRESS_ALLOWED_HOSTS` |
| `STALWART_INTERNAL_URL`  | with the key                             | Internal address of Stalwart for the administration client (Docker name, private IP, loopback); a public host name is refused unless listed below |
| `STALWART_ADMIN_KEY`     | with the URL                             | Stalwart administration API key (16 characters or more); never exported, logged or stored |
| `STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS` | no                         | Comma-separated public host names the internal URL may use (default none) |

The client lives in `src/stalwart/` and sends every request through the egress
guard. The JSContact mapping is described in `docs/stalwart-jscontact-mapping.md`.

## Contact mirror (C2)

With `STALWART_SERVICE_TOKEN` set, the server keeps `contact_refs` equal to
Stalwart: a full import on first start, then every 60 s an incremental pass
over `ContactCard/changes` (state token in `sync_state`; a token Stalwart can
no longer use triggers a new full import). A contact destroyed on Stalwart is
removed from the mirror, with an audit entry holding a snapshot of the row and
of its notes and tasks (the notes and tasks go with the row). Every 6 h a full
comparison runs and its drift report is stored; it changes nothing.

| Route / command                                | Meaning                                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /api/sync/status`                         | Stalwart up/down/unknown, last attempt and success, failures, mirror count, last drift |
| `POST /api/sync/reconcile`                     | Compare the whole mirror now and return the drift report (write token or session)    |
| `POST /api/sync/repair[?force=true]`            | Compare, then add, rewrite and remove so the mirror equals Stalwart (threshold below) |
| `npm run sync:report` / `npm run sync:repair`  | The same two commands from the shell (report exits 2 when there is drift; repair takes `-- --force`) |

Partial reads never reach the mirror. A full read fails the whole pass (counted
in `consecutive_failures` and `last_error`, nothing modified) when the number
of cards read differs from the number of ids, when the id list is shorter than
the reported total, or when the contacts capability or every address book is
missing.

Deletion safety threshold: a pass (full import, incremental, or repair) that
would remove more than 20 % of the mirror (and at least 10 rows), or any
removal when Stalwart returns an empty list for a non-empty mirror, applies
its creations and updates but no deletion. A warning is logged and the held
count is shown as `deletionsHeld` in `GET /api/sync/status` and in the drift
report. `POST /api/sync/repair?force=true` (write scope only) or
`npm run sync:repair -- --force` applies the removals, with the usual audit
entries.

The CLI runs in its own process without the server's pass lock. SQLite
serializes the writes, and a state token that the CLI moves is caught up at the
next polling cycle (a change replayed twice is harmless).

Reports hold ids and field names only. While Stalwart is unreachable the CRM
keeps working: reads and CRM-only data are served from SQLite, and a write to
`/api/contacts` answers 503 with `Retry-After: 60`. Polling never starts in
`NODE_ENV=test`. The company link is set when an organization name matches a
company name (case-insensitive); otherwise it is left as it is.

## API access, tokens and hardening

Every route except `/healthz` and the login routes needs credentials and a
named policy (`src/auth/policy.ts`), and a route added later is refused by
default: `src/auth/guard.ts` is the only place that decides, and the only
producer of the `Actor`; `src/auth/allowlist.ts` is the only allowlist
(`/healthz`, `POST /api/auth/login`, and the legacy OIDC login routes until R2
removes them). `test/route-registry.test.ts` fails when a route has neither. Two kinds
of credential are accepted on `/api/*`, and they are not interchangeable:

| Credential         | Sent as                         | Notes                                                                                                        |
| ------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| OIDC login session | `__Host-crm_session` cookie     | Mutations must be same-origin (`Sec-Fetch-Site: same-origin`, or an `Origin` matching `Host`), otherwise 403 |
| Sluice API token   | `Authorization: Bearer crm_...` | `read` scope: GET and HEAD only (403 otherwise); `write` scope: everything                                   |

A session cookie value is not a valid bearer, an API token cannot open or
manage a UI session, and `STALWART_SERVICE_TOKEN` is refused as a bearer.
A presented bearer decides alone: a bad one is 401 even next to a good cookie.
The audit log actor is `session:<email>` or `token:<id>`.

Tokens are managed from the logged-in session only: `POST /auth/tokens`
(`{name, scope}`; the token is in this response and never again),
`GET /auth/tokens`, `DELETE /auth/tokens/:id` (revokes at once; the row stays
for the audit trail). Only the SHA-256 digest is stored.

Hardening: security headers and a CSP with a per-request nonce
(`request.cspNonce`) on every response, including errors and redirects;
in-memory rate limits per client address (300 requests per minute except
`/healthz`, 20 rejected credentials per minute, 20 login starts per minute;
429 with `Retry-After`). Limits are per process and reset on restart.

| Variable      | Required             | Meaning                                                                                                                                                     |
| ------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRUST_PROXY` | no (default `1` in production, else `0`) | Number of trusted reverse-proxy hops; the client address is that many entries from the right of `X-Forwarded-For`. `0` ignores the header. Never `true` |

## Custom fields (metadata)

A field (`POST /api/meta/fields`) is identified by its `entity`, `key`, and
`type`. These three are immutable: a `PATCH` that changes one of them answers
422. To change a field's type, or to rename its key, delete the field and
create it again.

Deleting a field (`DELETE /api/meta/fields/:id`) removes its key from every
record of that entity in the same transaction, so the stored values are purged.
Each record touched gets one audit row (`cause` `purge:fields:<id>`, the record's
previous `custom_data` in `before`).

## Attachments

Uploads go to `ATTACHMENTS_DIR` (default `/data/attachments`). Each upload is streamed to `<id>.part` and renamed on completion; at startup `buildApp` deletes any leftover `.part` file, since this process is the only writer.

- Releasing a file is automatic only for writes that pass through the records routes (`/api/<entity>`): a file dropped from a note or record is removed when no stored row still references it.
- It is not automatic for the sync, nor for the planned S6 merges or metadata writes. Files referenced only through those paths are not released when the reference disappears.
- A file that was uploaded and never referenced by any record stays on disk until a future cleanup job removes it.
