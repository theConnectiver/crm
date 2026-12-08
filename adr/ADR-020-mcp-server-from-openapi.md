# ADR-020: The MCP server is generated from the OpenAPI document and runs every tool on the real route

- **Date**: 2026-12-07
- **Status**: proposed (until the owner accepts it)
- **Source**: parcel MCP-3 (owner decision: the CRM must be 100% usable by an AI client through MCP)

## Context

An external model must be able to do everything the UI does. A hand-written tool set would drift from the API, and a second implementation of the rules (rights, validation, audit, Stalwart write-through) would be a second place to get them wrong. The API already declares every route with a schema (`server/src/openapi.ts` enforces it), and the bearer token guard already decides access.

## Decision

- `POST /mcp` (Streamable HTTP, stateless, JSON answers) with `@modelcontextprotocol/sdk` pinned to `1.32.2` (published 2026-10-23, complies with `min-release-age`). One `Server` per request, no session store.
- `/mcp` never decides access. A request without `Authorization: Bearer` gets 401 with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource"`; any Bearer is forwarded unchanged.
- One tool per OpenAPI operation, generated at first use from `app.swagger()`. A tool runs `fastify.inject()` on the real route with the caller's `Authorization` header, so the guard, validation, audit and write-through are the ones the UI uses. A 4xx/5xx becomes an `isError` result carrying the status and message.
- Record routes (`/api/{entity}`) are expanded to `<entity>_list|get|create|update|delete`; list tools take a `filters` map for `field@operator`.
- What is not exposed lives in `server/src/mcp/descriptions.ts` with one reason per entry (browser sessions, credentials, SSE, binary up/downloads, push registration, `/mcp`, OAuth). A parity test fails when a registered route is neither a tool nor listed there, so a new route cannot be forgotten.
- Names, descriptions and annotations come from the operation, completed by an override table; destructive operations (DELETE, admin writes, merge, send, invitation answers) carry `destructiveHint`. Three business tools (`search_everything`, `contact_overview`, `schedule_follow_up`), the `crm://{contacts,companies,deals}/{id}` resources and the `daily_brief` prompt compose the same routes.

## Negative consequences

- A new route is an MCP tool with no extra code, but the parity test forces a decision on exclusion, and a weak summary should get a description override.
- Rights are exactly the token's: a read key cannot write, a domain-limited key stays limited, session-only routes answer 401/403 until the OAuth parcel gives them token access.
- The in-process call counts twice against the rate limit (the `/mcp` request and the route call), and each tool call pays one extra `inject`.
- Stateless means no server-initiated messages, no resumability; GET and DELETE on `/mcp` answer 405.

## Alternatives

- Hand-written tools calling services directly: duplicates rights and validation; rejected.
- HTTP calls back to our own public URL: adds a network hop and egress rules for no gain over `inject`.
- Stateful sessions: needs a session store and cleanup; no tool needs it.
