# ADR-019: OAuth 2.1 authorization server with user-bound scopes

Status: accepted

## Context

An AI client must be able to use the whole CRM through MCP, and sign-in must be
OAuth. Until now the API had two credentials: a browser session (cookie, one
user) and `crm_` API keys, which act as the super-admin and are refused on every
own-account route (mail, calendar, hub, settings, admin). A key therefore cannot
read a user's mail, and giving an AI the super-admin identity is not acceptable.

## Decision

The CRM server is its own OAuth 2.1 authorization server, implemented in
`server/src/oauth/` (MCP authorization spec: RFC 8414, 9728, 7591, 7009, PKCE S256).

- **Endpoints**: `/.well-known/oauth-authorization-server`,
  `/.well-known/oauth-protected-resource` (also `/mcp` and `/api` suffixed),
  `POST /oauth/register`, `GET /oauth/authorize`, `GET|POST /oauth/consent`,
  `POST /oauth/token`, `POST /oauth/revoke`. All are on the allowlist by name; the
  consent routes read the session cookie themselves, the others take no cookie.
- **Public clients only**, registered dynamically; redirect URIs are https or
  http on loopback and matched exactly. PKCE S256 is mandatory. No client secret.
- **Login stays the existing one** (Stalwart password + TOTP, cookie session). The
  session cookie is `SameSite=Strict`, so it is not sent on the cross-site
  navigation that starts `/oauth/authorize`. `/authorize` therefore validates the
  request and answers a small page that hops (meta refresh, same-site) to
  `/oauth/consent`, which carries the cookie. Without a session, consent redirects
  to `/login?next=<consent url>`; the front goes back there after a successful login
  (only paths starting with `/oauth/consent?` are accepted, so no open redirect).
  The consent page is **server-rendered** (French, CSP nonce, no script) rather
  than a front route: it is a security decision that must not depend on the SPA
  bundle, and it keeps the authorization request stateless (the parameters travel in the
  query and hidden fields and are revalidated at each step; nothing to expire or clean).
  The callback is also a hop page, because `form-action 'self'` makes Chrome refuse a
  form POST that redirects to another origin.
- **Tokens**: opaque, 256 random bits, SHA-256 digest stored. Code: single use,
  60 s, burned by any attempt (a wrong PKCE verifier cannot be retried; replaying a
  code revokes its grant). Access token 15 min. Refresh token 30 days, rotated at
  each use; replaying a spent refresh token revokes the whole grant.
- **Tables** (`0036_oauth.sql`): `oauth_clients`, `oauth_grants` (user, client,
  scopes, resource, revoked_at), `oauth_codes`, `oauth_tokens`. Grants cascade with the user.
- **Audit**: `audit_log` has a check constraint on `action`, so OAuth events use
  its existing verbs with entity `oauth_grants` / `oauth_tokens`: grant = create,
  token issue = create, code reuse / refresh reuse / revocation = update with a `cause`
  (`code_reuse`, `refresh_reuse`, `revoked`). Writes made with a token are audited as
  `oauth:<client_id>:<email>`.
- **Bearer failures** return 401 with
  `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`
  (plus `error="invalid_token"` for a bad token). The origin is `API_PUBLIC_URL`
  when set, else the request's; set it in production.

### Acting as the user

A valid access token makes the guard produce the same identity a session gives:
`principal = { kind: "session", subject, email, oauth }` and an Actor whose
`subject` is the user's Stalwart account id, so JMAP and calendar routes work and the
ownership rules (`requireOwnerChoice`, `currentUserId`) apply to the user. The Actor
role is `super-admin` only if the user is the super-admin **and** the grant carries
`admin:read` or `admin:write`; otherwise `user` (so the account switcher and the
`:accountId` check treat even the super-admin as themselves). The super-admin scopes are not
offered to other users on the consent page, and a forged tick is ignored; the
policy additionally requires the super-admin user.

### Scopes

`contacts|companies|deals|tasks|notes|tags:read|write`, `mail:read|send`,
`calendar:read|write`, `settings:read|write`, `admin:read|write`, `delete`.
**One table** (`oauth/scopes.ts`, method + route pattern -> scope) maps every route; the
guard is its only caller. A GET needs `<area>:read`, other methods `<area>:write`
(`mail:send` for mail: send, drafts, actions, folders and links); `write` and `send`
cover `read`. Any DELETE and the contact merge also need `delete`. A route that accepts OAuth
and has no row answers 403 (fail closed); a test pins that none is missing. `/api/:entity`
maps through the entity (`deal_notes` -> deals, `contact_notes` -> notes, ...); an entity
with no mapping is refused. The ICS feed URL is a secret that reads the whole calendar,
so it needs `calendar:write`.

### Policies

`oauth: true` is added to `session-or-token`, `own-account` and `super-admin`, and a
new `session-or-oauth` covers the routes of the caller's own data without
`:accountId` (hub, mail search, people, account lists, intake preferences). API keys are
refused there: a key has no user. `session` stays for login state, logout, session
management, push subscriptions and the SSE stream; a valid OAuth token on those answers
403. `/auth/tokens` moves to the new `super-admin-session`: an OAuth token must not mint keys.
CSRF stays exempt for Bearer only (unchanged).

### Rate limit

In addition to the per-address limit, one OAuth client acting as one user gets
`oauthRequestsPerMinute` (default 300) requests per minute; `/oauth/register` is limited
to 10 per minute per address and 2000 clients in total.

### Legacy keys and public routes

`crm_` keys are unchanged (scope read/write, domains, acts as the super-admin) and remain
the legacy path. `/openapi.json` is public, which also fixes the 403 a domain-limited key
got there. The OAuth endpoints answer permissive CORS (no credentials) so browser-based
MCP clients can register and exchange codes.

## Negative consequences

- Record visibility is still "everyone sees everything" (ownership is a field,
  not a right): a token for user A reads user B's contacts and deals if it holds the scope. What a
  token cannot do for another user is read their mailbox or calendar, name them as an owner,
  or act as the super-admin.
- A restart loses nothing: all state is in SQLite.
- Dropping `crm_` keys later means removing `session-or-token`'s token flag and the key store.

## Alternatives

- Keep only `crm_` API keys: rejected, they have no per-user identity, no consent screen and no
  narrowing of scopes, and MCP clients expect OAuth discovery and dynamic registration.
- Delegate to an external identity provider: rejected, it adds a service to run and the CRM
  already owns users and sessions.

## Amendment: resource indicators (RFC 8707)

Tokens are bound to an audience. `resource` is normalized (trailing slash dropped, no fragment) and must be the server origin, `/mcp` or `/api`, else `invalid_target`. When omitted, the grant is bound to `{origin}/mcp`, the canonical resource advertised in the protected-resource metadata, so standard MCP clients need no change. The audience lives on the grant and on each token (`oauth_tokens.resource`, null means the grant's). A refresh may keep or narrow it (origin to `/mcp` or `/api`), never widen it. The guard and `/mcp` refuse an OAuth token whose audience is not one of this server's resources. Grants created before this change have a null audience and stay accepted. `crm_` API keys are unaffected.
