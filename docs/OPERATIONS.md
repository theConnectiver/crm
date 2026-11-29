# Operations runbook (stub)

Scope: deploy and run the CRM image. Backup and restore arrive with D2.

## What runs

One container (`Dockerfile`): the Fastify + SQLite server, which also serves the
built front. It runs as the non-root `node` user, listens on port 3000, keeps
all state in `/data` (SQLite file `/data/crm.db`) and answers `GET /healthz`.

## Deploy with Dokploy

1. Create a Dokploy application of type Compose from this repository, branch `dev`,
   compose file `compose.yml`.
2. Set the environment variables below in Dokploy (never in the repository).
3. Deploy. The container is healthy when `/healthz` answers `{"status":"ok"}`.
4. Run the smoke test from the host: `node scripts/smoke.ts http://127.0.0.1:3000`.

`compose.yml` publishes only `127.0.0.1:${CRM_PORT:-3000}:3000` and carries no
Traefik labels: Traefik runs on the host network and routes by file.

## Environment variables

Names are read by `server/src/config.ts`. Secrets are set only in Dokploy.

| Variable | Required | Secret | Meaning |
|---|---|---|---|
| `SESSION_SECRET` | yes | yes | At least 32 characters |
| `OIDC_ADMIN_SUB` | yes | no | Exact `sub` of the admin account at Stalwart (see `server/README.md`) |
| `OIDC_REDIRECT_URI` | yes | no | Public https callback URL of the CRM |
| `OIDC_CLIENT_SECRET` | no | yes | Public PKCE flow when unset |
| `STALWART_SERVICE_TOKEN` | no | yes | JMAP service token |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_ADMIN_EMAIL` | no | no | Defaults in `server/src/config.ts` |
| `STALWART_URL`, `EGRESS_ALLOWED_HOSTS` | no | no | Stalwart base URL and the only hosts the server may call |
| `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | no | no | Session limits (30 and 12) |
| `LOG_LEVEL` | no | no | `info` by default |
| `CRM_PORT` | no | no | Host loopback port (3000) |

## Traefik file route

On the host, add a file route to Traefik's dynamic configuration (host name and
port are examples; the real host comes from OP2):

```yaml
http:
  routers:
    crm:
      rule: Host(`crm.example.com`)
      entryPoints: [websecure]
      tls: {}
      service: crm
  services:
    crm:
      loadBalancer:
        servers:
          - url: http://127.0.0.1:3000
```

### Client address and `TRUST_PROXY`

`TRUST_PROXY` is the number of trusted proxy hops in front of the server (an
integer, never `true`). The client address, used by every rate limit, is the
entry that many hops from the right of `X-Forwarded-For`: a forged left part
is ignored. Default: 1 when `NODE_ENV=production`, otherwise 0 (header
ignored). `compose.yml` sets `TRUST_PROXY=1` for Traefik. Keep the port bound
to loopback: a client that reaches the server directly could forge the header.

### Security headers

The server sets them itself (HSTS without `preload` or `includeSubDomains`, a
CSP with a nonce per HTML response, `no-store` except for `/assets/*`), so
Traefik needs no header middleware.

## Data

The named volume `crm-data` holds `/data`. Do not delete it: it is the database.

## Backup (D2)

To be written with D2: online SQLite backup, schedule, retention, restore command.
