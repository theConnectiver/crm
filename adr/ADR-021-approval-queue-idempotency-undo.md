# ADR-021 — Approval queue, idempotency and undo for API clients

- **Date**: 2026-12-07
- **Ticket**: SAFE-1/3
- **Session**: ai-approvals

## Context

An AI assistant drives the CRM with Bearer credentials (API keys now, OAuth tokens later). It acts alone, except for sending mail, deletes, contact merges, invitation replies and admin writes, which a person must approve. Every action must be undoable, and a retried call must not run twice.

## Decision

- A `preHandler` on every route holds a request authenticated by a Bearer (not a session, not a feed URL) that matches one table (`approvals/sensitive.ts`: method + route pattern). It stores a `pending_actions` row and answers 202 `{pendingActionId, status:"pending"}`. Sessions are never held.
- `POST /api/approvals/:id/approve` (session only; the owner or the super-admin) replays the stored request with `app.inject` under a one-shot credential that `app.tokens.verify` resolves to the original requester, so the route runs as that requester and the guard checks apply again. Reject, approve and the result are audited in `audit_log`. A Bearer caller may only GET its own actions.
- `Idempotency-Key` on Bearer POST/PATCH/PUT/DELETE: key + requester + request hash + response kept 24 h; same request returns the stored response, a different one returns 422.
- `POST /api/undo/:auditId` restores the `before` snapshot of an audit entry for CRM records, refused with 409 if the record changed since; contacts (held on Stalwart) are refused with 422.

## Negative consequences

- A key has no user: its actions belong to the super-admin, who approves them. Admin and mail routes are session-only today, so their rules apply once an OAuth token reaches them.
- The replay credential wraps `app.tokens.verify` without touching `auth/`; the OAuth work must keep that hook working or expose an equivalent.
- Held contact deletes and merges fail at approval for a crm_ key (no Stalwart actor); they need an OAuth token bound to a user.

## Alternatives considered

- _Not captured at decision time._

## Addendum: OAuth callers

An OAuth access token is a Bearer caller too. The held action stores the grant id, client, user and scopes (`pending_actions.user_id` is the OAuth user). Approval replays the request as that user with those scopes through a one-shot `oat_replay_` credential: the 15-minute access token may be gone, but a revoked grant or a disabled user refuses the replay. Approve and reject stay session-only (owner or super-admin). Undo needs the write scope of the audited entity, plus `delete` when it undoes a create.
