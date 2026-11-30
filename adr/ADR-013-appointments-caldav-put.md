# ADR-013: Appointments written by CalDAV PUT with the administration key, iMIP only for outside participants

- **Date**: 2026-11-30
- **Status**: proposed (until the owner accepts it). Replaces the JMAP-only choice of `docs/PRD.md` section 12.5 for invitations.
- **Supersedes**: the choice "appointments through JMAP Calendars, invitations left to Stalwart" in `docs/PRD.md` section 12.5
- **Source**: `docs/spikes/V1-internal-auth-access.md` section B(b), decision D6 of the spike

## Context

The amendment planned to write appointments with JMAP `CalendarEvent/set` and to let Stalwart send the invitations (iTIP). Spike V1 section B(b) tested this on Stalwart 1.2.1 with an organizer, an internal participant, an external participant (a disposable non-user account on mail.theconnective.fr; no real third party was contacted) and an address that does not resolve:

- JMAP `CalendarEvent/set` stored the event but sent nothing, in all three ways tried (`replyTo` and `sendTo`, `calendarAddress` with `sendTo`, `calendarAddress` alone). Neither the internal nor the external participant received anything.
- CalDAV `PUT` of an event with `ORGANIZER` and `ATTENDEE` lines sent the invitation to the local participants and added the event to their calendars. It worked with the organizer's app password and with the administration key as Bearer on the organizer's calendar.
- iMIP mail (`text/calendar` sent with `EmailSubmission`) reached the outbound path: for the unresolvable address Stalwart produced a failure notice in the organizer's mailbox. Local participants received the mail but no event was added to their calendars.

Whether Stalwart also mails an external attendee after a CalDAV `PUT` was not observed (the spike could not reach a real external mailbox). The owner must settle it with one real external test mailbox before parcel CA3.

## Decision

1. Appointments are written with CalDAV `PUT` on the organizer's calendar, using the administration key, with the organizer's `ORGANIZER` and the `ATTENDEE` lines. Stalwart sends the invitation to participants hosted on the server and adds the event to their calendars.
2. The CRM keeps only a link to the event (its uid, the contact and the deal), not a copy of the event. Reading the event back (JMAP or CalDAV) for an event created by CalDAV was not tested by V1.
3. Participants outside the server get an iMIP `REQUEST` mail sent by the CRM from the organizer's account (`Email/set` and `EmailSubmission/set` with the administration key). This is sent only after the owner has answered the duplicate question (below).

Open risk, to be closed before CA3: if Stalwart also mails an external attendee after a CalDAV `PUT`, the iMIP mail of point 3 duplicates the invitation. Test with one real external mailbox owned by the owner.

## Alternatives

- JMAP `CalendarEvent/set` plus iMIP for every participant, sent by the CRM: the fallback in the spike. Kept if CalDAV `PUT` with the administration key stops working. It needs the CRM to build every invitation, which the amendment wanted to avoid.
- CRM sends its own invitation mails and keeps its own calendar: rejected, a second calendar store.
- Organizer sends the invitation from a mail client: the last fallback, no automatic invitation.

## Negative

- The choice rests on Stalwart 1.2.1 behaviour. A later version may change it: the fixture tests of CA1 and CA3 must fail if CalDAV `PUT` stops inviting local participants.
- JMAP Calendars is still an IETF draft (risk R10 in docs/PRD.md §12.6), so writing through JMAP is not the chosen path.
- External participants depend on the iMIP path, whose duplicate question is open. Until it is answered, the CRM must not send iMIP to external participants by default.
- The administration key writes into every user's calendar. A bug in the CRM guard would let one user write an event in another user's calendar. Mitigation: the guard of A3 checks the organizer's `accountId` before every write.

## Implementation note (CA4)

- Participants outside the server: the CRM sends no iMIP mail. The question of a double invitation stays open until recipe OP8 (one real external mailbox). If Stalwart does not mail external attendees after the `PUT`, the CRM needs an explicit iMIP step, to be added behind that answer.
- Reading back: the event created by CalDAV is read by `GET` of its `.ics` (the participants' answers are the `PARTSTAT` of the organizer's copy), not through JMAP. This is proven only against the fixture; OP8 checks it on the real server.
- Updates send `If-Match` with the entity tag read just before, so an answer recorded by Stalwart in between is not overwritten (the update answers 409).
- Cancellation re-writes the event with `STATUS:CANCELLED` and a higher `SEQUENCE`. Whether Stalwart turns this into a `CANCEL` for the participants is checked in OP8.
- An update re-writes the whole VEVENT from the fields the CRM manages. Properties it does not manage (VALARM, X-* properties, an RRULE set by another client) are lost on the first update.
