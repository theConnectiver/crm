# INT-0: Stalwart 1.2.1 iTIP handling (spike)

Parcel INT-0, Domain 27, batch A (L36). Docs only. Related: PRD section 15 (D-I2, D-I5, D-I6), `docs/spikes/V1-internal-auth-access.md` (B(b)).

## Method and gap

- Source read: `stalwartlabs/stalwart` tag `v1.2.1` (read-only, raw files): `crates/email/src/message/ingest.rs`, `crates/groupware/src/calendar/itip.rs`, `crates/groupware/src/calendar/write.rs`, `crates/groupware/src/scheduling/event_update.rs`, `crates/jmap/src/calendar_event/set.rs`, `crates/jmap/src/calendar_event/query.rs`, `crates/smtp/src/inbound/data.rs`, `crates/smtp/src/queue/mod.rs`, `crates/registry/src/schema/structs.rs`. The repo's generated admin schema (`server/src/stalwart/admin/generated/`) only lists the two permissions and the settings object names; field names come from `structs.rs`.
- No live experiment was run. The local fixture (`e2e/multi-user/fixture/stalwart.ts`) uses a fake JMAP calendar server (`server/test/fixtures/jmap-calendar-server.ts`), not Stalwart, so it cannot exercise scheduling. No real external sender exists (D-I6 pending). Every finding below is from source reading: [Likely] at best until the checks at the end are run. The Stalwart documentation site pages for scheduling were not reachable (404).

## (1) Received REQUEST inserted into the attendee calendar

Verdict [Likely, from source]: yes, but only under all of these conditions (`ingest.rs` l.507-575, `itip.rs` l.672-690):

| Condition | Detail |
| --- | --- |
| Scheduling enabled | setting `CalendarScheduling.enable` (`itip_enabled`) |
| Not spam | message not classified as spam (else Junk, no iMIP processing) |
| Sender authenticated | `SenderAuthentication` is `Submission` (sent by an authenticated local user) or `DmarcPass` (inbound SMTP with DMARC result `Pass`, or an envelope sender starting with `dmarc-`). Plain `Unauthenticated` is skipped silently |
| Permission | recipient account holds `calendarSchedulingReceive` |
| MIME part | `text/calendar` with a `method` attribute, at most 4 parts, size below `maxItipSize` |
| Auto-add allowed (new event only) | setting `autoAddInvitations` is true, OR the event is changed by a principal, OR the sender address matches an `Email` of a contact card in the recipient's own contacts (JMAP/CardDAV contacts, not CRM contacts). Otherwise the message is rejected internally with `AutoAddDisabled` and nothing is added |

Other rules [Likely]: the sender for `Delivery` is the first `From` address, so organizer/sender mismatch is checked against `From` (`SenderIsNotOrganizer` error). An update, cancel or reply for an existing uid merges into the stored event without the auto-add test. A non-request for an unknown uid is dropped (`EventNotFound`). Mail stays in the inbox either way.

Consequence: the default value of `autoAddInvitations` is not visible in the repo and must be read (check 1). V1 B(b) saw "mail received, no event added" for iMIP sent by a local account through `EmailSubmission`; that fits the `Submission` origin plus auto-add policy, or a sender that is not the organizer [Guessing: not distinguishable from the notes].

## (2) Attendee participationStatus change sends a REPLY

- CalDAV `PUT` (`dav/calendar/update.rs`, `ItipMode::Send`) [Likely]: Stalwart diffs old and new iCalendar (`itip_update`, `event_update.rs`); when the account is an attendee of a foreign organizer it calls `attendee_handle_update` and produces a REPLY to the organizer. Needs `CalendarScheduling.enable`, a calendar address on the account, permission `calendarSchedulingSend`, event end in the future.
- JMAP `CalendarEvent/set` (`jmap/calendar_event/set.rs` l.250, 1051): scheduling messages are sent only when the argument `sendSchedulingMessages` is `true` (default `false`), with the same status checks (`ItipSendStatus::resolve`: enabled, calendar address, `calendarSchedulingSend`, not in the past). [Certain: default is false in the 1.2.1 source.] This explains V1 B(b) "JMAP stored but nothing delivered" only if V1 omitted the flag or the permission was missing; V1 notes say the flag was tried [Guessing: permission of the admin key was the cause].
- The CRM Agenda `/reply` route (`server/src/calendar/routes.ts` ~l.405-415) sends `CalendarEvent/set` without `sendSchedulingMessages`, so today it sends no REPLY. [Certain]
- Whether the administration key carries `calendarSchedulingSend` for the target account (it acts with another `accountId`) is not provable from source alone [Guessing]; CalDAV with the key as Bearer worked for scheduling in V1 B(b)-caldav-admin, which suggests it does for the organizer path [Likely].
- Delivery of a REPLY to an external organizer goes through the normal outbound queue (DKIM-signed by Stalwart); not observable here.

## (3) Authentication verdict readable through JMAP

[Likely]: `smtp/inbound/data.rs` builds `Authentication-Results` (DKIM, SPF, iprev, DMARC) and writes it into the stored message when `dc.add_auth_results` is true (default true in that expression, `unwrap_or(true)`, l.580). It is a plain header, so JMAP `Email/get` with `header:Authentication-Results:asText` (or `header:Authentication-Results:asText:all`) should return it. Forgery analysis (Stalwart v1.2.1): `smtp/src/queue/spool.rs` l.491-496 writes `raw_headers` (Received, then our `Authentication-Results`, built at `smtp/src/inbound/data.rs` l.414-443/580-581) before the received message, so our header is prepended as the topmost one [Certain]. A grep for removal of inbound `Authentication-Results` in `smtp/src/inbound/data.rs`, `smtp/src/queue/spool.rs` and `email/src/message/ingest.rs` finds none (the only other hits are the ARC chain and the header-id table): an external sender can therefore ship its own `Authentication-Results: <our-host>; dmarc=pass`, which stays in the stored message BELOW ours [Likely: absence of a strip found by search, not proven; check 6 settles it]. Parser rule for INT-1: read only the topmost header (`header:Authentication-Results:asText`, never `:all`), require the authserv-id to equal exactly our configured hostname, otherwise `verified=false`. If `add_auth_results` is turned off in the deployment, no own header exists and `verified` must stay false [Likely]. `server/src/mail/jmap/email.ts` currently fetches no `header:*` property (list: id, threadId, mailboxIds, keywords, from, to, subject, receivedAt, size, preview, hasAttachment), so INT-1 must add it for the detail fetch. Messages sent by a local account (origin `Submission`) carry no DMARC result [Likely]; they are NOT treated as verified for now (see Decisions).

## (4) CalendarEvent/query `uid` filter

[Certain from source]: `CalendarEventFilter::Uid` exists and is applied (`jmap/calendar_event/query.rs` l.249, `cache.uid_matches`). Use `filter: { uid: "<uid>" }`. The repo's `server/src/calendar/jmap.ts` builds filters only from `inCalendars`, `after`, `before`; a `uid` key must be added. Property name on `CalendarEvent/get` is `uid`.

## Decisions

- Insertion path for INT-3: server-side `CalendarEvent/set` (create with `status: tentative`/`participationStatus: tentative`, `sendSchedulingMessages` absent), not Stalwart auto-scheduling. Reasons: auto-add is a global switch (`autoAddInvitations`) or contact-dependent, so it cannot honor the per-user switch (I2, D-I2); it would also run for unverified mail through the DMARC rule only (we want our own `verified` rule: organizer equals From plus authentication result); and a CRM-side insert never sends anything to the organizer. Before inserting, `CalendarEvent/query` by `uid` for idempotency and `sequence` comparison. Leave `autoAddInvitations` off [Likely default; verify] so Stalwart does not insert a second copy; if it is on, the uid check still prevents duplicates but double-processing is possible: read the setting at deploy (check 1). Fallback if the JMAP create is refused or stores no attendee copy: CalDAV `PUT` with the key and `Schedule-Agent: NONE`-style suppression [Guessing].
- Reply path for INT-2: JMAP `CalendarEvent/set` on the attendee's own event with `participants/<id>/participationStatus` and `sendSchedulingMessages: true`, same route for the mail card and Agenda `/reply`. Verify the key has `calendarSchedulingSend` (check 2); fallback: CalDAV `PUT` of the attendee copy (V1 retained method), then, if Stalwart sends nothing, build the iMIP `REPLY` ourselves and submit it with `EmailSubmission` from the user's account.
- `verified` source for INT-1: `verified = organizer address equals From address AND the topmost Authentication-Results header (header:Authentication-Results:asText) has authserv-id exactly equal to our configured hostname AND shows dmarc=pass (or dkim=pass aligned with the From domain)`; else `false` (card shown with warning, no auto insert). The former branch "submitted by a local account" is dropped: no trustworthy JMAP marker of the `Submission` origin is confirmed. Note for that open question: in `email/src/message/ingest.rs` l.517-547 the Submission origin takes the sender from the envelope-from, not the From header, so a future Submission branch must compare the organizer with the envelope-from and not with From. INT-3 inserts only when `verified` is true (and per-user switch on); `Submission` mail is shown unverified until check 7 is resolved.

## Seven checks once a real external mailbox exists

1. Read the setting `CalendarScheduling` (admin API: `enable`, `autoAddInvitations`, `maxItipSize`) and the permissions of the target role and of the administration key (`calendarSchedulingReceive`, `calendarSchedulingSend`). Record the values.
2. From the external mailbox send a Gmail/Outlook-style REQUEST to a disposable account with `autoAddInvitations` off then on; check with `CalendarEvent/query` by `uid` whether the event appears, and read `Authentication-Results` of that message through JMAP (expect `dmarc=pass` and our authserv-id).
3. Send the same REQUEST from a spoofed From (DMARC fail) and from a domain without DMARC: confirm no auto-add, header shows fail/none, and the CRM marks it unverified.
4. Update (higher `SEQUENCE`) and `CANCEL` from the external side: confirm Stalwart applies or ignores them, and that the CRM path (query by `uid`, then set) is idempotent.
5. As the attendee, set `participationStatus` to `accepted` through JMAP `CalendarEvent/set` with `sendSchedulingMessages: true` using the administration key; confirm the REPLY reaches the external mailbox (and not twice). Repeat with a CalDAV `PUT`. Also the open V1 question: whether a CalDAV `PUT` of an event with a real external attendee already sends an iMIP mail (duplicate risk, OP8).
6. From an external mailbox send a message carrying a forged `Authentication-Results: <our-host>; dmarc=pass` header (with a failing or absent real DMARC): read the stored headers through JMAP, confirm our own header is topmost and the CRM yields `verified=false`.
7. Open question: find a trustworthy JMAP-visible marker of a message submitted by a local account (and its envelope-from vs From behaviour); until then Submission mail stays unverified.
