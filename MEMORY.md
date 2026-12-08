# MEMORY

Durable knowledge about this CRM (a fork of Atomic CRM). One sentence per bullet, freshest first. Maintained by the `documentator` agent: see [.claude/agents/documentator.md](.claude/agents/documentator.md).

## Stack

- The data layer is a Node server in `server/` (Fastify, zod, SQLite in WAL mode via `better-sqlite3`); Supabase is gone, and the old `supabase/` material is upstream history only.
- Contacts, mail and calendar live in the Stalwart mail server (JMAP, CardDAV, CalDAV); the CRM mirrors contacts in `contact_refs` and reads mail and agenda live.
- Login is OIDC against Stalwart; the browser uses a session cookie, API clients use a Bearer token.
- Deployment is one Docker image (server plus built front, non-root, state in `/data/crm.db`) run by Dokploy on the COSMO VPS behind Traefik; `main` is production and `dev` is the integration branch.
- The front is React 19, Vite, shadcn-admin-kit and Tailwind 4, talking to the server through an HTTP data provider; the UI is French, with no text buttons.
- Records follow a generic API with `field@operator` filters, a metadata engine for custom fields and pipelines, and an audit log of every mutation.
- Outbound HTTP goes only to allowed hosts (egress guard); no telemetry or third-party calls.

## AI access

- The CRM is its own OAuth 2.1 server (PKCE, dynamic client registration, rotating user-bound tokens, fine scopes); `crm_` API keys are legacy.
- `/mcp` exposes one tool per OpenAPI operation, and a parity test fails when a route is neither a tool nor excluded; see `docs/mcp.md`.
- Sensitive Bearer actions (send, delete, merge, invitation reply, admin) are held in an approval queue with `Idempotency-Key` and undo; approving is a human, session-only act.
- The assistant is an external model plugged in over API as an ordinary MCP client; mail content stays on the server unless the owner changes decisions D-I1 and D-H6 (open question in PRD 18.7).

## Working rules

- Plans live in `docs/PRD.md` (amendments), `docs/MISSION.md` (parcels and batches) and `docs/ROADMAP.md`; one parcel is one PR to `dev` and one fresh test session.
- Committed files are in English; `docs/ROADMAP.md` is French.
- Heavy checks (docker, e2e) run through the manual `heavy.yml` workflow or the CircleCI heavy lane; the light gate runs on CircleCI.
