# HUB-0: Stalwart 1.2.1 change feeds and per-contact queries (spike)

Parcel HUB-0, Domain 29 (`docs/MISSION.md` L52), decisions D-H4 and D-H8 (`docs/PRD.md` section 17). Date 2026-12-04. Status: source reading done, measurements NOT run. Operator parcel for ORCHA, read-only, against production.

## Fixture verdict

The local fixture is FAKE. `e2e/multi-user/local-stack.ts` starts `e2e/multi-user/fixture/stalwart.ts`, which composes `server/test/fixtures/jmap-mail-server.ts`, `jmap-calendar-server.ts`, `jmap-server.ts` and the admin and auth fakes. There is no Stalwart binary and no Docker. The mail and calendar fakes answer `canCalculateChanges: false`; only `jmap-server.ts` (contacts) emulates `ContactCard/changes`. A measurement on it would only time the fake, so none was made and none is invented here. Gap against the row: no measured result for (1) to (4), and no 10 000-mail mailbox.

## (a) What the Stalwart v1.2.1 source says

Raw files read at tag `v1.2.1` (read-only): `crates/jmap/src/changes/get.rs`, `crates/jmap/src/api/event_source.rs`, `crates/common/src/auth/access_token.rs`. The GitHub API was not reachable, so `crates/email/**`, query code and push manager code were not read. Line numbers are those of the raw files.

| # | Finding | Tag |
| --- | --- | --- |
| 1 | `Email/changes` is implemented by the generic `ChangesLookup::changes` (`get.rs` l.147-230); `Email` maps to `SyncCollection::Email`, items (not containers) (l.156-159). | [Certain] |
| 2 | `sinceState` `Initial` returns the whole log (`Query::All`, l.27-47). `Exact(id)` equal to the current state returns an empty response with `newState` = state (l.48-80). | [Certain] |
| 3 | `cannotCalculateChanges` is raised when the change log is truncated ("Change log is truncated") or the since state is invalid ("Since state is invalid") for any `sinceState` other than Initial (`get.rs` l.395-403). Also raised for `Quota` and every object type not listed (l.222-229). Retention length of the log is not in these files. | [Certain] on the error, [Guessing] on how old a state must be |
| 4 | `maxChanges` 0 is `invalidArguments`; otherwise capped at `changes_max_results` (l.231-239). Paging by `hasMoreChanges` with intermediate states exists (l.372-390). Default value of the cap not read. | [Certain] / [Guessing] |
| 5 | `CalendarEvent/changes` exists: `CalendarEvent` maps to `SyncCollection::Calendar`, items (l.200-204), with `Calendar` as the container variant (l.195-199). Hidden or unshared events are reported as destroyed (`HiddenChanges::ReportAsDestroyed`, l.117-143), so a rights change looks like a delete. | [Certain] |
| 6 | Access check for changes: `assert_has_access(accountId, Collection::Email)` and `CalendarEvent` (l.157, 201). `has_access` is true when `is_member`, and `is_member` is true for the owner, member groups OR any token with `Permission::Impersonate` (`access_token.rs` l.629-633, l.866-873). So an admin token holding `Impersonate` can call `Email/changes` and `CalendarEvent/changes` with another `accountId`. Whether the production admin key holds `Impersonate` is not visible in the repo (it already works for `Email/query` with an explicit `accountId`, which suggests yes). | [Likely] |
| 7 | EventSource (`GET /jmap/eventsource?types=Email,CalendarEvent&ping=N&closeafter=no`): sends `event: state` with `{changed: {<accountId>: {<Type>: <state>}}}`, throttled by `event_source_throttle` (`event_source.rs` l.115, 191-201); `ping` is clamped to at least 30 s outside tests (l.89-92). `types` accepts `*` or data type names, unknown names are 400 (l.61-69). | [Certain] |
| 8 | EventSource subscribes with `subscribe_push_manager(&access_token, types)` (l.112) and the stream renews the token and breaks when `member_ids()` change (l.148). `member_ids()` is the own account plus `member_of` only (`access_token.rs` l.603-607), with NO `Impersonate` clause, unlike `is_member`. So an admin token probably receives state changes of the admin's own account, not of an impersonated mailbox. Subscription filtering inside the push manager was not read. | [Likely] that impersonated EventSource does NOT work; [Guessing] on the manager |
| 9 | `Email/query` filters by `from` and `to` and its latency on 10 000 mails: nothing in the files read. | [Guessing] |

## (b) Measurement script plan (Operator, read-only)

Preconditions: owner's admin mailbox, admin key from the vault (never printed, passed through env), no `/set`, no `EmailSubmission`, no mail sent. Node 22, no dependency. ORCHA runs it; results go into the table below. Log only status, state strings, counts and timings, never subjects or addresses.

```js
// hub0-measure.mjs  (throwaway, not committed). Env: JMAP_URL (api url), ES_URL (eventsource url), KEY, ACCOUNT_ID, CONTACT (an address present in the mailbox)
const H = { authorization: `Bearer ${process.env.KEY}`, "content-type": "application/json" };
const A = process.env.ACCOUNT_ID;
const MAIL = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];
const CAL = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars"];
async function call(using, calls) {
  const t = performance.now();
  const r = await fetch(process.env.JMAP_URL, { method: "POST", headers: H, body: JSON.stringify({ using, methodCalls: calls }) });
  const j = await r.json();
  return { ms: performance.now() - t, status: r.status, res: j.methodResponses };
}
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1];
const out = {};

// (1) Email/changes: current state, then since it, then a bogus state.
const g = await call(MAIL, [["Email/get", { accountId: A, ids: [] }, "a"]]);
const state = g.res[0][1].state;
out.emailState = state;
const same = await call(MAIL, [["Email/changes", { accountId: A, sinceState: state, maxChanges: 50 }, "a"]]);
out.emailChangesSame = { ms: same.ms, name: same.res[0][0], created: same.res[0][1].created?.length, type: same.res[0][1].type };
const old = await call(MAIL, [["Email/changes", { accountId: A, sinceState: "0", maxChanges: 50 }, "a"]]);
out.emailChangesOld = { name: old.res[0][0], type: old.res[0][1].type, hasMore: old.res[0][1].hasMoreChanges, n: old.res[0][1].created?.length };
const bogus = await call(MAIL, [["Email/changes", { accountId: A, sinceState: "zzzz", maxChanges: 50 }, "a"]]);
out.emailChangesBogus = { name: bogus.res[0][0], type: bogus.res[0][1].type };
// Re-run later (hours, then a day) with the saved `state` to learn how long a state stays valid: record the first cannotCalculateChanges age.

// (2) CalendarEvent/changes.
const cg = await call(CAL, [["CalendarEvent/get", { accountId: A, ids: [] }, "a"]]);
const cstate = cg.res[0][1].state;
const cc = await call(CAL, [["CalendarEvent/changes", { accountId: A, sinceState: cstate, maxChanges: 50 }, "a"]]);
out.calendar = { state: cstate, name: cc.res[0][0], type: cc.res[0][1].type, ms: cc.ms };
const cc0 = await call(CAL, [["CalendarEvent/changes", { accountId: A, sinceState: "0", maxChanges: 50 }, "a"]]);
out.calendarOld = { name: cc0.res[0][0], type: cc0.res[0][1].type };

// (3) EventSource with the admin key, impersonated accountId: connect, wait 120 s while the owner receives a real mail
// (or while any new mail arrives; do NOT send one), print each event with the accountId keys only.
const ac = new AbortController();
setTimeout(() => ac.abort(), 120_000);
const es = await fetch(`${process.env.ES_URL}?types=Email,CalendarEvent&ping=30&closeafter=no`, { headers: { ...H, accept: "text/event-stream" }, signal: ac.signal });
out.eventSource = { status: es.status, contentType: es.headers.get("content-type"), events: [] };
try {
  for await (const chunk of es.body) {
    const s = Buffer.from(chunk).toString();
    for (const block of s.split("\n\n").filter(Boolean)) {
      const ev = /event: (\w+)/.exec(block)?.[1];
      let accounts;
      try { accounts = Object.keys(JSON.parse(/data: (.*)/.exec(block)?.[1] ?? "{}").changed ?? {}); } catch {}
      out.eventSource.events.push({ at: Date.now(), ev, accounts });
    }
  }
} catch {}
// Expected reading: state events naming ACCOUNT_ID = impersonation works; only pings or the admin's own account = it does not.

// (4) Latency, 30 runs each. from/to filters use CONTACT; headers = 200 ids.
const q = async (filter) => call(MAIL, [["Email/query", { accountId: A, filter, sort: [{ property: "receivedAt", isAscending: false }], limit: 200 }, "q"]]);
const hdr = ["id", "mailboxIds", "from", "to", "receivedAt", "keywords", "subject"];
const lat = { from: [], to: [], get200: [] };
let ids = [];
for (let i = 0; i < 30; i++) {
  const f = await q({ from: process.env.CONTACT });
  lat.from.push(f.ms); ids = f.res[0][1].ids ?? ids;
  lat.to.push((await q({ to: process.env.CONTACT })).ms);
  lat.get200.push((await call(MAIL, [["Email/get", { accountId: A, ids: ids.slice(0, 200), properties: hdr }, "g"]])).ms);
}
const total = (await call(MAIL, [["Email/query", { accountId: A, calculateTotal: true, limit: 1 }, "t"]])).res[0][1].total;
out.latency = { mailboxTotal: total, fromP95: p95(lat.from), toP95: p95(lat.to), get200P95: p95(lat.get200), idsReturned: ids.length };
console.log(JSON.stringify(out, null, 1));
```

Record: total mail count (the gap against 10 000 is stated if lower), the p95 values, the three `Email/changes` answers, whether `CalendarEvent/changes` answers, and the EventSource event list. Also note the `urn:ietf:params:jmap:calendars` capability name from `/jmap/session` in case production lists another.

Results table for the Operator run:

| Item | Result | Date |
| --- | --- | --- |
| Email/changes since current state | works, 47 ms, 0 created | 2026-12-05 |
| Email/changes old or invalid state (cannotCalculateChanges) | error `invalidArguments` (not `cannotCalculateChanges`): treated as `cannotCalculateChanges`, drop the state and rebuild | 2026-12-05 |
| CalendarEvent/changes | works, 20 ms; with state "0": `invalidArguments`, same handling | 2026-12-05 |
| EventSource, admin key, impersonated accountId | not measured (not runnable through the operator tools): not relied on | 2026-12-05 |
| p95 Email/query from / to, Email/get 200 | from 53 ms, to 33 ms, Email/get 41 ms; not representative (mailbox total: 4 mails). Per-contact lookups go through the local index only | 2026-12-05 |

Measured on production Stalwart 1.2.1 with the service account mailbox.

Mode decision (D-H8, HUB-5): polling with `CalendarEvent/changes` every 20 s per user (bounded concurrency of 4, one cursor per user, per-user isolation) plus a reconcile over the last 30 days every 15 min (default, `EVENT_INDEX_RECONCILE_MINUTES` overrides); a full rebuild on `invalidArguments` or `cannotCalculateChanges`.

Known limits (HUB-5): a recurring event is indexed by its first occurrence only, and the reconcile removes stale entries only inside its 30-day window.

## (c) Provisional mode decision (D-H8) and gate

- Provisional mode [Likely]: `Email/changes` and `CalendarEvent/changes` per user with a stored state, driven by polling every 15 to 20 s. On `cannotCalculateChanges`, rebuild the cursor with `Email/query` (`receivedAt` ascending after the cursor) and a 30-day reconcile. Reason: the changes methods are certain in the source (rows 1 to 5), while impersonated EventSource is [Likely] NOT delivering (row 8), and the 30 s minimum ping and the throttle make it no faster than 15 to 20 s polling anyway.
- Fallback if `Email/changes` fails on production: polling every 15 to 20 s of `Email/query` after the cursor, plus the 30-day reconcile every 5 min (as `docs/spikes/PUSH-stalwart-change-feeds.md`).
- Upgrade to EventSource trigger only if measurement (3) shows state events for the impersonated account; it then replaces the poll tick, not the changes calls.
- Gate for HUB-2 (and HUB-3, HUB-4, HUB-5): the Operator results above are filled in. HUB-2 may start its schema work before, since the index is a rebuildable cache, but HUB-3 must not choose its mode until rows (1), (2) and (3) are measured. If p95 of `Email/query` by from or to on the real mailbox exceeds 1 s, the per-contact lookups go through the local index only, never a live query.
