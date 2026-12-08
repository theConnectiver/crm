# MCP server (API section)

The CRM is also an MCP server: an AI client plugged in over HTTP can do everything the UI does. Decision record: `adr/ADR-020-mcp-server-from-openapi.md`.

## Endpoint

- `POST {origin}/mcp`: Streamable HTTP, stateless, JSON answers (no SSE stream, no session id). `GET` and `DELETE` answer 405.
- Authentication: `Authorization: Bearer <token>`. `/mcp` accepts any Bearer and passes it to the real routes, which accept or refuse it per call (a `crm_` API key or an OAuth access token, see `adr/ADR-019-oauth-authorization-server.md`). An unknown, expired or revoked token, an OAuth token bound to another audience, or no Bearer header, gets `401` with `WWW-Authenticate: Bearer resource_metadata="{origin}/.well-known/oauth-protected-resource"`.
- `{origin}` is `API_PUBLIC_URL` when set, otherwise the request's own origin.
- The route sits behind the same security plugins as the rest of the API (security headers and CSP, rate limit, egress rules for outgoing calls).

## Tools

One tool per OpenAPI operation, generated from `GET /openapi.json`'s source (`app.swagger()`), run by `fastify.inject()` on the real route with the caller's `Authorization` header. UI and MCP share one code path and the same rules.

- Resource indicator (RFC 8707): `/oauth/authorize` and `/oauth/token` accept `resource` (absolute URI, no fragment; trailing slash ignored). It must be this server's origin, `{origin}/mcp` or `{origin}/api`, else `invalid_target`. A client that sends none is bound to `{origin}/mcp` (the `resource` of `/.well-known/oauth-protected-resource`). The audience is stored on the grant and each token; a refresh keeps it or narrows it (origin to `/mcp` or `/api`), never widens it. `/mcp` and the API refuse an OAuth token bound elsewhere with `401` and `resource_metadata`. `crm_` API keys are unaffected.
- Names are stable snake_case: `<resource path words>_<verb>`, verb = `list` (collection), `get` (item or singleton), `create`, `update`, `replace` (PUT on an item), `delete`; action routes keep their action word (`mail_send`, `admin_queue_retry`, `calendar_appointments_cancel`). `/api/{entity}` is expanded per entity: `contacts_list`, `contacts_get`, `contacts_create`, `contacts_update`, `contacts_delete`, and the same for companies, deals, tasks, tags, notes... Read-only views (`*_summary`, `users`) only get list and get.
- Input: path params and query params are top-level properties; a JSON body goes in `body`. Record list tools also take `filters`, a map `{"field@operator": "value"}` (operators eq, neq, gt, gte, lt, lte, like, ilike, in, is, cs; `order`, `limit`, `offset`, `q` are separate properties).
- Output: `structuredContent` is `{status, data, contentRange?}`; the text content repeats it as a short line plus JSON. An HTTP error returns `isError: true` with `{status, error: true, message}`.
- Annotations: `readOnlyHint` for reads, `destructiveHint` for DELETE, admin writes, merge, sending mail, answering invitations and the like, `idempotentHint`, `openWorldHint` for operations that reach people outside the CRM. Descriptions say what the tool does, when to use it and its side effects; weak OpenAPI summaries are overridden in `server/src/mcp/descriptions.ts`.
- Business tools: `search_everything`, `contact_overview`, `schedule_follow_up`.
- Resources: `crm://contacts/{id}`, `crm://companies/{id}`, `crm://deals/{id}`. Prompt: `daily_brief`.

## Not exposed

Listed with one reason each in `EXCLUDED` (`server/src/mcp/descriptions.ts`): browser login/session/logout; API token management (`/auth/tokens`); `/openapi.json` and `/healthz`; the SSE stream `/api/events`; binary uploads and downloads (attachments, mail blobs, the HTML renderer, the public ICS feed); Web Push registration; browser session management; `/mcp` itself; OAuth endpoints and `/.well-known/*`. `server/test/mcp-parity.test.ts` fails when a registered route is neither a tool nor excluded.

## Approvals

Sensitive actions (deletes, merges, mail sends, admin changes) made with a Bearer credential are held, not run: the tool answers "PENDING USER APPROVAL" with the `pendingActionId`, and the model must not retry. Poll `approvals_get`; `approvals_list` lists your held actions and `undo` reverts one audited change. Approving or rejecting is a human decision: those routes are session-only and are not tools. For an OAuth caller the action is stored with its grant, user and scopes and replays as that user after approval, even if the 15-minute access token has expired, unless the grant was revoked. See `adr/ADR-021-approval-queue-idempotency-undo.md`.

Held requests are stored with secret fields (password, secret, token, key values) redacted: `GET /api/approvals[/:id]` never returns them, and the real body is kept in a separate column only until the action runs or is rejected. A response that carries a secret is cached under `Idempotency-Key` redacted; the replayed answer has the header `Idempotent-Secret-Redacted: true`. Details of a held action are visible to the grant or API key that made it, and to the session of the user it belongs to (not to other users, the super-admin included). Every Bearer undo is held, and an undo of a create needs the `delete` scope. An API key revoked before approval makes the approval fail.

## Known limits

Backlog, not fixed:

- A super-admin token (OAuth) is limited to its own mailbox even with an admin scope: the admin scope opens `/api/admin/*` only; the browser session of the super-admin keeps the cross-mailbox view (SAFE-1).
- A request interrupted while running under an `Idempotency-Key` stays at 409 ("still running") for 24 hours, until the key expires.
