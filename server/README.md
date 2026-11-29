# CRM server: login configuration

Login is delegated to Stalwart through OIDC. After the flow the server accepts
only the admin account, failing closed.

| Variable | Required | Meaning |
|---|---|---|
| `OIDC_ADMIN_SUB` | yes (server refuses to start without it, except `NODE_ENV=test`) | Exact `sub` claim of the admin account at Stalwart |
| `OIDC_ADMIN_EMAIL` | no (default `admin@cosmohpi.com`) | Admin email, compared case-insensitively |
| `SESSION_IDLE_MINUTES` | no (default 30) | Idle timeout, slides on use |
| `SESSION_MAX_HOURS` | no (default 12) | Absolute session lifetime, whatever the activity |

A login is accepted only if `sub === OIDC_ADMIN_SUB`, the email matches
`OIDC_ADMIN_EMAIL`, `email_verified` is not `false`, and `accountId` /
`account_id`, when present, equals `"g"`. Anything else answers 403.

## How to obtain `OIDC_ADMIN_SUB`

1. Deploy once on a test instance (any non-empty placeholder value works).
2. Sign in with the Stalwart admin account. The login is refused (403), which is expected.
3. Read the `sub` field of the ID token Stalwart issued (decode the JWT payload
   from the token response, for example in the provider logs or a debugger on
   the operator's machine).
4. Set that exact value as `OIDC_ADMIN_SUB` in the Dokploy environment variables
   of the real deployment. Never reuse it from an untrusted source.

## Stalwart JMAP client

| Variable | Required | Meaning |
|---|---|---|
| `STALWART_SERVICE_TOKEN` | for contact sync | Bearer token of the service account; never logged |
| `STALWART_URL` | no (default `https://mail.cosmohpi.com`) | Base URL of Stalwart; its host must be in `EGRESS_ALLOWED_HOSTS` |

The client lives in `src/stalwart/` and sends every request through the egress
guard. The JSContact mapping is described in `docs/stalwart-jscontact-mapping.md`.
