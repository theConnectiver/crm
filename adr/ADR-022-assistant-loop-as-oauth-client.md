# ADR-022 — Assistant loop as an OAuth client of the CRM's own MCP endpoint

- **Date**: 2026-12-09
- **Ticket**: AI-3 [SEC]
- **Session**: l63-ai3-assistant-loop

## Context

Decision D-A5 (PRD 18.3): the assistant is one more MCP client, with no special privilege. The model is external and reached over an OpenAI-compatible endpoint configured by AI-1. Decisions D-I1 and D-H6 stay in force (open question 18.7): no mail content reaches a model.

## Decision

- **Placement**: `server/src/assistant/` (next to the AI-2 bench), not a top-level `assistant/`. The loop is TypeScript, shares the server's tooling, the settings reader (`readAssistantKey`) and the audit writer, and ships in the same image. It is still a separate module: it imports no route, store or database table except the settings row and the audit writer, and talks to the CRM only through an `Http` seam (`fetchHttp` for the network, `injectHttp` for in-process and tests) hitting `/oauth/*` and `/mcp`.
- **Token**: dynamic client registration (public client, `redirect_uri` `http://127.0.0.1/assistant/callback`, nothing listens there), PKCE S256, RFC 8707 `resource=<origin>/mcp`, authorization code. Consent is a `ConsentProvider` injected by the caller: the owner's tap on the real consent page, signed in with their session. The loop never holds a session or a key. The grant is bound to that user by the server. The token is revoked (RFC 7009) when the run ends.
- **Scopes**: the AI-1 allowed list, re-validated against `ASSISTANT_SCOPES` before any request. `mail:*`, `delete`, `settings`, `admin:*` are refused client side and are not in the list; the server filters them again on the consent page.
- **Tools**: the loop offers the model exactly what `tools/list` returns for its token, the same list any client gets. It adds none and removes none. Approve and reject are session-only routes and are not tools, so a held action (202 `pendingActionId`) can only be approved by a person; the loop records the id and tells the model not to retry.
- **Bounds**: at most `maxSteps` model calls (default 8) and `maxMs` (default 60 s, enforced by an abort signal on the model call and a check before each tool call). The access token lives 15 minutes, so a run never needs a refresh.
- **Journal**: one `audit_log` row per run (`entity` `assistant_run`, actor `assistant`) with the task, status, steps (tool, redacted arguments, 300-character excerpt, pending id) and held ids. Written in a `finally`, so failures are journaled too.
- **Model**: `openAiChat` (chat completions with tools). Tests use a stub model and `injectHttp`; no network.

## Negative consequences

- Scheduling and the owner's consent flow in the UI belong to AI-4 and AI-5; until then nothing calls `runAssistantTask` in production.
- Tool results go to the model as the server answers them. Scope filtering is the only guard on content, which is why no mail scope exists for the assistant. A prompt injection in a CRM record can still make the model ask for an action; the approval queue holds the sensitive ones.
- Most sensitive routes need the `delete` or a mail scope, which the assistant lacks, so today they answer 403 rather than being held. Calendar replies are the held path reachable with the AI-1 scopes.

## Alternatives considered

- A top-level `assistant/` package: a second build and dependency set for a few hundred lines.
- Calling routes in process with a service credential: simpler, but it is a privilege no other client has and bypasses the consent evidence.
