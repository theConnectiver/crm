# ADR: Grants issued before audience enforcement

## Context
Per-surface token audience (RFC 8707) is enforced: a token bound to `/mcp` serves only `/mcp`, one bound to `/api` only direct API calls, the origin (and legacy null) both. Grants made with `resource=<origin>/mcp` (what MCP clients send) now get 401 on direct `/api` calls.

## Decision
- No data migration. Stored audiences already record what the user consented to; rewriting them could only widen a grant (privilege widening) or silently revoke one.
- Grants bound to `/mcp` stay `/mcp`-only. A client that needs `/api` re-authorizes with an explicit `resource=<origin>/api` (or the origin for both).
- Legacy grants with a null resource (consent covered the whole server) and origin-bound grants keep serving both surfaces.
- The 401 for a valid token of the wrong audience carries `WWW-Authenticate: Bearer error="invalid_token", error_description="token audience does not cover api; authorize again with resource=<origin>/api"`, so the client knows what to request.

## Consequences
Clients that mixed `/mcp` consent with direct `/api` calls must re-consent once. No grant gains reach.
