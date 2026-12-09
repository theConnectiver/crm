# ADR-l66crm2: Automations and signed outgoing webhooks

Status: accepted (CRM-2, batch L66).

## Decision

- Events are read from `audit_log` with a persisted cursor (`automation_cursor`), plus a scan of overdue tasks. No record mutation site is touched; a rule never fires on a row written by an automation (`actor` starts with `automation:`), so there is no loop.
- A rule has one trigger, up to five equality conditions, and one action: a signed webhook or a task. It is owned by a user; the super-admin can see and disable every rule.
- Webhook hosts come from a dedicated allowlist (`AUTOMATION_WEBHOOK_HOSTS`, empty by default). The Stalwart allowlist is not widened. A call goes through `createEgressFetch` (host checked before any connection, redirects refused) over a fetch pinned to public addresses (`push/pinnedAgent.ts`), so a private or rebinding answer is refused at connect time. URLs must be https, without port or credentials, with a host name (no IP literal).
- Signature: HMAC-SHA256 over `<timestamp>.<body>`, headers `x-cosmo-timestamp` and `x-cosmo-signature: v1=<hex>`. The secret is generated server-side, shown once, stored sealed with AES-256-GCM (key derived from the session secret) so it can sign, and never logged or returned again.
- Delivery: at most 4 attempts, backoff 30 s, 2 min, 8 min; an egress refusal is final. Every attempt is recorded in `automation_deliveries`, visible to the owner.
- Creating a rule, and enabling one, through a Bearer caller is held in the approval queue (data leaves the CRM). Scopes: `settings:read` and `settings:write`.

## Alternatives

- Hook every mutation function: touches many sites, easy to miss one.
- Reuse `EGRESS_ALLOWED_HOSTS`: would let a rule reach Stalwart.

## Consequences

- A rule held in the queue returns its secret to the approver's response only; the owner recreates the rule from the CRM session to see it.
- Events are at-least-once within a tick; the unique `(automation_id, event_key)` makes a replay a no-op.
