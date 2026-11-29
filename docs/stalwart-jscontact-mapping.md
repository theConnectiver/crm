# Stalwart JMAP Contacts: JSContact mapping and client notes

Parcel C1. Code: `server/src/stalwart/` (`client.ts`, `errors.ts`, `mapping.ts`).
Tests: `server/test/stalwart-client.test.ts`, `server/test/stalwart-mapping.test.ts`,
fake server in `server/test/fixtures/jmap-server.ts`.

Status: written from RFC 8620 (JMAP core), RFC 9610 (JMAP for Contacts) and
RFC 9553 (JSContact), and tested against a fake server only. Nothing in this
document has yet been checked against the real Stalwart 1.2.1. The read-only
live check with the OP1 token is pending (see "Live check").

## Client

| Item         | Behavior                                                                                                                                                                                                                                                                                                  |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capabilities | `urn:ietf:params:jmap:core` and `urn:ietf:params:jmap:contacts`, both sent in `using`; the session must advertise both                                                                                                                                                                                    |
| Session      | `GET <base>/.well-known/jmap` (redirects followed by the egress guard), then `GET <base>/jmap/session` if the first answers 404. Account id is `primaryAccounts["urn:ietf:params:jmap:contacts"]`. The session is cached and dropped when a response carries a different `sessionState`                   |
| API URL      | The session `apiUrl` must have the same scheme and host as the configured base URL, otherwise the client refuses (the token is never sent to a host chosen by a response)                                                                                                                                 |
| Methods      | `ContactCard/query`, `ContactCard/get`, `ContactCard/set`, `ContactCard/changes`, `AddressBook/get`; one method call per HTTP request, call id `c0`                                                                                                                                                       |
| Auth         | `Authorization: Bearer <STALWART_SERVICE_TOKEN>`; the token is a constructor argument, kept in a private field, and is not part of any error message, log field or URL                                                                                                                                    |
| Egress       | The constructor takes a `fetch` and has no default: production passes `app.egressFetch` (`createStalwartClient`)                                                                                                                                                                                          |
| Timeout      | 15 s per attempt (`timeoutMs`); a timeout raises `JmapTimeoutError` and is not retried                                                                                                                                                                                                                    |
| Retry        | Only on HTTP 5xx and 429, up to 3 retries. Delay is `min(5 s, 200 ms * 2^n)` with jitter in [50%, 100%], raised to `Retry-After` (seconds, capped at 30 s). 401 and 403 raise `JmapAuthError` at once; other 4xx raise `JmapHttpError`; network errors raise `JmapNetworkError`; none of these is retried |

### Paging and changes

- `queryAllContactIds` pages with `position` and `limit` and stops at `total`
  or an empty page, so a server that caps `limit` below the requested size
  still gives the full list. If `queryState` moves between pages, it starts
  again (3 attempts), so the list is consistent.
- `getContacts` splits ids into chunks of the server's `maxObjectsInGet` (500 if
  absent) and returns the state of the first chunk (the oldest, which is the
  safe start for a later `changes`).
- `contactChanges(sinceState, {maxChanges})` is one call and exposes
  `hasMoreChanges`. `collectContactChanges` follows it to the end and merges:
  created then destroyed inside the window disappears; updated after created
  stays created; destroyed wins over updated.
- `cannotCalculateChanges` raises `JmapCannotCalculateChangesError`: the caller
  (C2) must run a full sync.

### Errors

| JMAP                                             | Raised or returned                                                                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Method error `["error", {type}]`                 | `JmapMethodError` with `type` (for example `stateMismatch` on a stale `ifInState`)                                                                          |
| `/changes` method error `cannotCalculateChanges` | `JmapCannotCalculateChangesError`                                                                                                                           |
| `notCreated`, `notUpdated`, `notDestroyed`       | Returned in the `setContacts` result as `SetFailure` `{id, type, kind, description?, properties?}`; `throwOnSetFailures` turns them into one `JmapSetError` |

`SetFailure.kind`: `invalidProperties`, `invalidPatch` map to `validation`;
`notFound` to `not_found`; `forbidden` to `forbidden`; `stateMismatch`,
`willDestroy`, `alreadyExists` to `conflict`; `overQuota` to `quota`;
`tooLarge` to `too_large`; anything else to `unknown`.

## JSContact to `contact_refs`

`toMirror(card)` reads these values. Columns not listed here (`gender`,
`status`, `tags`, `company_id`, `sales_id`, `first_seen`, `last_seen`,
`has_newsletter`, `custom_data`) are CRM-only: Stalwart never writes them and
the mapping never touches them. `state` and `synced_at` are set by the sync (C2).

| Mirror value                 | JSContact source (RFC 9553)                  | Rules                                                                                                                 |
| ---------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `first_name`                 | `name.components[kind="given"].value`        | First component of that kind                                                                                          |
| `last_name`                  | `name.components[kind="surname"].value`      | First component of that kind. `surname2`, `prefix`, `given2`, `suffix` and the rest are not mapped                    |
| `title`                      | `titles[*].name`                             | First entry (by `pref`, then order) whose `kind` is not `role`                                                        |
| `background`                 | `notes[*].note`                              | First note                                                                                                            |
| `linkedin_url`               | `links[*].uri`, else `onlineServices[*].uri` | First URI whose host is `linkedin.com` or a subdomain. When absent on write, a `Link` with `kind: "contact"` is added |
| `avatar`                     | `media[*].uri`                               | First entry with `kind: "photo"`, stored as `{"src": uri}`                                                            |
| `email_jsonb`                | `emails[*]`                                  | `[{email, type}]` from `address`; `type` is `Work` if `contexts.work`, `Home` if `contexts.private`, else `Other`     |
| `phone_jsonb`                | `phones[*]`                                  | `[{number, type}]` from `number`, same type rule                                                                      |
| `companyName` (not a column) | `organizations[*].name`                      | First organization. C2 resolves it to `company_id`                                                                    |

List order is `pref` ascending (missing `pref` counts as 101), then insertion
order.

## Unmapped fields are kept

`applyMirror(base, input)` returns a new card (the input is never mutated):

- A card property that is not mapped (`uid`, `prodId`, `created`,
  `addressBookIds`, `nicknames`, `addresses`, `anniversaries`, vendor
  properties with a prefix, and so on) is copied as is.
- Inside a mapped property, the entry is updated in place: an existing e-mail
  or phone with the same value is kept whole (label, `pref`, features, unknown
  keys) and only its `work` or `private` context changes if the requested type
  differs; other contexts stay. An existing organization, title, note, link or
  photo has only its mapped key replaced.
- Name components other than the two mapped ones stay in place. `name.full` is
  rebuilt as `given surname` when a mapped name part is written (so a free-form
  value such as `Ada King Lovelace` is replaced on a name write, and kept when
  the input does not mention a name part).
- `undefined` in the input leaves a field alone; `null` (or an empty list)
  removes the mapped entry.
- New entries get a new id (`e1`, `p1`, `o1`, ...) unused in that card.
- Lists are merged against the card that was read: an entry the CRM list no
  longer holds is removed, and that is the only way an entry is removed. The
  order of an existing list is not rewritten into `pref`.

`diffCards(before, after)` turns the result into a `ContactCard/set` update,
by path and never a whole `emails` or `phones` map: a changed field is
`emails/e1/address` or `phones/p1/contexts`, an added entry is `emails/e2`, a
removed entry is `emails/e1: null`. Only entries present in `before` (the card
as read) can be removed, so an entry added on Stalwart after the read is in
neither card and survives the write. `updateContact(client, id, input)` reads
the card, sends this patch with `ifInState` set to the state it read, and on
`stateMismatch` reads again and retries once, then throws `JmapConflictError`.
A `ContactCard/set` that creates cards is not retried after a 5xx
(`JmapUncertainWriteError`): the card may exist already. `newContactCard`
builds a create payload with `addressBookIds`.

Round trip, covered by tests: `toMirror(applyMirror(undefined, v))` equals `v` for
every mapped value, and a write over a rich card changes nothing outside the
mapped properties.

## Live check (pending, owner token OP1)

To run once with the read-only token, no write call: `getSession()` (capability
and account id), `getAddressBooks()`, `queryContacts({limit: 3})`,
`getContacts(ids)`. Points the fake server cannot confirm and that this check
must settle: whether `apiUrl` has the same host as the base URL, the exact
`maxObjectsInGet` and query limits, `ContactCard/query` filter support, and the
shape of Stalwart's `ContactCard` (property names as in RFC 9553).
