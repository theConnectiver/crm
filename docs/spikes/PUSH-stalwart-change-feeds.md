# Spike PUSH: Stalwart 1.2.1 change feeds for mail and calendar polling

Date: 2026-12-02. Parcel: PUSH-ADR (batch L25). Status: spike note, not a decision. Feeds the scheduler design of PUSH-4 and PUSH-5.

## Verdict

Unverified against a real Stalwart. No Stalwart 1.2.1 instance was reachable from this session, and `e2e/multi-user/local-stack.ts` does not start one: it starts the repository's fake servers (`server/test/fixtures/jmap-mail-server.ts` and the like), which know no `Email/changes` or `CalendarEvent/changes`. Nothing below about those two methods was observed on the wire. Proving them is a task for a session with the production-like Stalwart (as spike V1 did), before PUSH-4 relies on them.

## How the server talks to Stalwart today

- One administration client (`server/src/stalwart/admin/client.ts`) sends JMAP method calls with the administration key and an explicit `accountId`: `mail()` (capability `urn:ietf:params:jmap:mail`), `calendars()`, `contacts()`, `submission()`, `settings()`.
- Mail reads: `Email/query` sorted by `receivedAt` (descending), filtered by `inMailbox` or `text`, then `Email/get` (`server/src/mail/jmap/email.ts`, `folders.ts`, `mailbox.ts`). No `Email/changes`, no `queryChanges`, no EventSource.
- Calendar reads: `Calendar/get`, `CalendarEvent/query` (filters `inCalendars`, `after`, `before`; sort `start`) and `CalendarEvent/get` (`server/src/calendar/jmap.ts`). Calendar writes through JMAP store the event but send no invitation (spike V1, B(b)).
- Mirror of accounts: a `setInterval().unref()` job in `server/src/stalwart/sync.ts`.

## What the standards say (not observed)

- `Email/changes` (RFC 8621 and RFC 8620 section 5.2): `{accountId, sinceState, maxChanges}` returns `oldState`, `newState`, `hasMoreChanges`, `created`, `updated`, `destroyed`. `Email/get` with no ids returns `state`, which is the first cursor. A server answers `cannotCalculateChanges` when the state is too old; the client then falls back to a query.
- `CalendarEvent/changes` is the same shape under `urn:ietf:params:jmap:calendars` (JMAP Calendars draft). Stalwart 1.2.1 support for it is the open question; V1 only proved `CalendarEvent/query`, `get` and `set` and that `/jmap/session` lists the calendars capability.
- `Email/changes` lists every created or updated email in the account, including Sent, Drafts, Junk and flag updates, so it needs a second step (`Email/get` of `mailboxIds`, `keywords`, `from`, `receivedAt`) to apply the PRD rules (inbox only, not Junk, Trash or Sent, not own mail).

## Fallback design (works with calls we already use)

Mail: store per user the newest `receivedAt` seen (and the ids at that second, to avoid losing ties). Each poll: `Email/query` with `filter {inMailbox: <inbox id>, after: <cursor>}` (RFC 8621 `after` is on `receivedAt`), sort `receivedAt` ascending, `limit` 50, then `Email/get` for `from`, `subject`, `receivedAt`, `keywords`. Skip the user's own address. A first run with no cursor sets the cursor to now and sends nothing. Cost: one query per user per poll, one `get` only when something is new.

Calendar: `CalendarEvent/query` with `after` and `before` covering now to now plus the reminder window, then `CalendarEvent/get`. For invitations, an event whose `participants` include the user and that is new is detected by comparing ids against `push_sent`. The `updated` property filter is a candidate only if real Stalwart accepts it, which is also unverified; otherwise compare against the ids already ledgered.

## Recommended polling design per user

- Poll only users with an active subscription and at least one enabled trigger (risk R-P2), every 60 s, concurrency bounded, one user failing never stops the others.
- Prefer `Email/changes` with a stored `state` per user in `push_cursors` if the real server proves it; on `cannotCalculateChanges` or any unexpected answer, reset to the fallback query. Start with the `receivedAt` query design, since it needs no new Stalwart behaviour and the cursor table is the same.
- Reminders and the overdue digest are computed from the clock and the CRM database (tasks) and from `CalendarEvent/query` on a short window, with `push_sent` as the idempotency ledger (event id plus user plus kind).
- To close the gap: run `Email/get {ids: []}`, `Email/changes` and `CalendarEvent/changes` against the production-like Stalwart with a disposable account, record the three request and response shapes here, and decide before PUSH-4 is merged.
